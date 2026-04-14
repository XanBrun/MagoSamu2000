#!/usr/bin/env python3
"""
SPC – Sistema Profesional de Conexión
spc_hub.py – HUB Raspberry Pi

Funciones:
  - Escucha Firebase Realtime Database (polling)
  - Valida PIN
  - Reenvía datos al ESP32 (Serial o WiFi UDP)
  - Gestión de seguridad y logs

Requisitos:
  pip install requests pyserial

Configuración:
  Edita el archivo spc_config.json o variables de entorno
"""

import json
import time
import logging
import os
import sys
import threading
from datetime import datetime

# ============ DEPENDENCIAS OPCIONALES ============
try:
    import requests
    REQUESTS_AVAILABLE = True
except ImportError:
    print("[SPC] ERROR: instala requests: pip install requests")
    REQUESTS_AVAILABLE = False

try:
    import serial
    import serial.tools.list_ports
    SERIAL_AVAILABLE = True
except ImportError:
    print("[SPC] AVISO: pyserial no disponible (sin comunicación serial)")
    SERIAL_AVAILABLE = False

try:
    import socket
    UDP_AVAILABLE = True
except ImportError:
    UDP_AVAILABLE = False

# ============ LOGGING ============
logging.basicConfig(
    level=logging.INFO,
    format='[%(asctime)s] %(levelname)s %(message)s',
    datefmt='%H:%M:%S',
    handlers=[
        logging.StreamHandler(),
        logging.FileHandler('spc_hub.log', encoding='utf-8')
    ]
)
log = logging.getLogger('SPC-HUB')

# ============ CONFIGURACIÓN ============
DEFAULT_CONFIG = {
    "firebase_url": "",            # https://xxx-default-rtdb.firebaseio.com
    "poll_interval": 1.5,          # segundos entre polls
    "serial_port": "",             # /dev/ttyUSB0 o COM3, vacío=auto-detectar
    "serial_baud": 115200,
    "esp32_ip": "",                # IP del ESP32 si usa WiFi UDP
    "esp32_port": 4210,            # Puerto UDP del ESP32
    "mode": "serial",              # "serial", "wifi_udp", "both"
    "log_level": "INFO",
    "watchdog_timeout": 30,        # segundos sin respuesta antes de reintentar
}

CONFIG_FILE = os.path.join(os.path.dirname(__file__), 'spc_config.json')


def load_config():
    """Carga configuración desde archivo o variables de entorno"""
    config = DEFAULT_CONFIG.copy()
    
    # Cargar desde archivo
    if os.path.exists(CONFIG_FILE):
        try:
            with open(CONFIG_FILE, 'r') as f:
                file_config = json.load(f)
                config.update(file_config)
            log.info(f"Configuración cargada desde {CONFIG_FILE}")
        except Exception as e:
            log.warning(f"Error leyendo config: {e}")
    
    # Variables de entorno (tienen prioridad)
    env_map = {
        'SPC_FIREBASE_URL': 'firebase_url',
        'SPC_SERIAL_PORT': 'serial_port',
        'SPC_ESP32_IP': 'esp32_ip',
        'SPC_MODE': 'mode',
    }
    for env_key, cfg_key in env_map.items():
        val = os.environ.get(env_key)
        if val:
            config[cfg_key] = val
    
    return config


def save_config(config):
    """Guarda configuración en archivo"""
    try:
        with open(CONFIG_FILE, 'w') as f:
            json.dump(config, f, indent=2, ensure_ascii=False)
    except Exception as e:
        log.error(f"Error guardando config: {e}")


# ============ FIREBASE CLIENT ============
class FirebaseClient:
    def __init__(self, url: str):
        self.url = url.rstrip('/')
        self.last_timestamp = 0
        self.cached_pin = None
        self.pin_cache_time = 0
        self.PIN_CACHE_DURATION = 60  # segundos
        
    def get(self, path: str) -> dict | None:
        """GET a Firebase path"""
        try:
            url = f"{self.url}/{path}.json"
            r = requests.get(url, timeout=5)
            r.raise_for_status()
            return r.json()
        except requests.exceptions.ConnectionError:
            log.error("Sin conexión a Firebase")
            return None
        except requests.exceptions.Timeout:
            log.warning("Timeout Firebase")
            return None
        except Exception as e:
            log.error(f"Error Firebase GET {path}: {e}")
            return None
    
    def put(self, path: str, data) -> bool:
        """PUT a Firebase path"""
        try:
            url = f"{self.url}/{path}.json"
            r = requests.put(url, json=data, timeout=5)
            r.raise_for_status()
            return True
        except Exception as e:
            log.error(f"Error Firebase PUT {path}: {e}")
            return False
    
    def get_input(self) -> dict | None:
        """Obtiene /magic/input con detección de cambio"""
        data = self.get('magic/input')
        return data
    
    def get_pin(self) -> str | None:
        """Obtiene PIN con cache"""
        now = time.time()
        if self.cached_pin and (now - self.pin_cache_time) < self.PIN_CACHE_DURATION:
            return self.cached_pin
        
        pin = self.get('magic/config/pin')
        if pin:
            self.cached_pin = str(pin).strip('"')
            self.pin_cache_time = now
        return self.cached_pin
    
    def is_new_message(self, data: dict) -> bool:
        """Verifica si el mensaje es nuevo por timestamp"""
        if not data or 't' not in data:
            return False
        ts = data.get('t', 0)
        if ts > self.last_timestamp:
            self.last_timestamp = ts
            return True
        return False


# ============ SERIAL SENDER ============
class SerialSender:
    def __init__(self, port: str, baud: int):
        self.port = port
        self.baud = baud
        self.ser = None
        self.connected = False
        
    def auto_detect_port(self) -> str | None:
        """Detecta automáticamente el puerto ESP32"""
        if not SERIAL_AVAILABLE:
            return None
        
        ports = serial.tools.list_ports.comports()
        for p in ports:
            desc = str(p.description).lower()
            hwid = str(p.hwid).lower()
            # Detectar ESP32 por VID/PID o descripción
            if any(x in desc for x in ['cp210', 'ch340', 'ftdi', 'esp32', 'usb serial']):
                log.info(f"ESP32 detectado en: {p.device}")
                return p.device
        
        log.warning("No se detectó ESP32 automáticamente")
        return None
    
    def connect(self) -> bool:
        if not SERIAL_AVAILABLE:
            log.warning("pyserial no disponible")
            return False
        
        port = self.port or self.auto_detect_port()
        if not port:
            log.error("No se encontró puerto serial")
            return False
        
        try:
            self.ser = serial.Serial(port, self.baud, timeout=2)
            time.sleep(0.5)
            self.connected = True
            log.info(f"Serial conectado: {port} @ {self.baud}")
            return True
        except Exception as e:
            log.error(f"Error serial {port}: {e}")
            self.connected = False
            return False
    
    def send(self, data: dict) -> bool:
        """Envía JSON por serial"""
        if not self.connected or not self.ser:
            if not self.connect():
                return False
        
        try:
            msg = json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n'
            self.ser.write(msg.encode('utf-8'))
            self.ser.flush()
            log.info(f"Serial TX: {msg.strip()}")
            return True
        except serial.SerialException as e:
            log.error(f"Error serial TX: {e}")
            self.connected = False
            self.ser = None
            return False
        except Exception as e:
            log.error(f"Error TX: {e}")
            return False
    
    def close(self):
        if self.ser:
            try:
                self.ser.close()
            except:
                pass
            self.connected = False


# ============ UDP SENDER ============
class UDPSender:
    def __init__(self, ip: str, port: int):
        self.ip = ip
        self.port = port
        self.sock = None
        
    def connect(self) -> bool:
        if not UDP_AVAILABLE or not self.ip:
            return False
        try:
            self.sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            self.sock.settimeout(2)
            log.info(f"UDP preparado: {self.ip}:{self.port}")
            return True
        except Exception as e:
            log.error(f"Error UDP: {e}")
            return False
    
    def send(self, data: dict) -> bool:
        if not self.sock:
            if not self.connect():
                return False
        
        try:
            msg = json.dumps(data, ensure_ascii=False, separators=(',', ':'))
            self.sock.sendto(msg.encode('utf-8'), (self.ip, self.port))
            log.info(f"UDP TX → {self.ip}:{self.port} : {msg[:80]}")
            return True
        except Exception as e:
            log.error(f"Error UDP TX: {e}")
            return False
    
    def close(self):
        if self.sock:
            try:
                self.sock.close()
            except:
                pass


# ============ PAYLOAD FORMATTER ============
def format_for_esp32(data: dict) -> dict:
    """
    Simplifica el payload para el ESP32
    Formato compacto para pantalla pequeña
    """
    msg_type = data.get('type', 'unknown')
    
    if msg_type == 'card':
        mode = data.get('m', 'ciudad')
        d = data.get('data', data.get('d', {}))
        card_code = data.get('c', '--')
        card_index = data.get('i', 0)
        
        out = {
            'type': 'card',
            'c': card_code,      # ej: "4H"
            'i': card_index,     # ej: 17
            'm': mode,
        }
        
        if mode == 'ciudad':
            out['n'] = d.get('nombre', '--')[:20]    # nombre (max 20 chars)
            out['la'] = round(d.get('lat', 0), 2)
            out['lo'] = round(d.get('lng', 0), 2)
            
        elif mode == 'pais':
            out['n'] = d.get('nombre', '--')[:20]
            out['mo'] = d.get('monumento', '--')[:24]
            out['la'] = round(d.get('lat', 0), 2)
            out['lo'] = round(d.get('lng', 0), 2)
            
        elif mode == 'provincia':
            out['n'] = d.get('provincia', '--')[:24]
            
        elif mode == 'pelicula':
            out['n'] = d.get('pelicula', '--')[:20]
            out['a'] = d.get('actor', '--')[:20]
        
        return out
    
    elif msg_type == 'book':
        out = {
            'type': 'book',
        }
        if data.get('url'):
            out['url'] = data['url'][:100]
        elif data.get('text'):
            out['txt'] = data['text'][:200]
        return out
    
    # Tipo desconocido
    return {'type': 'unknown', 'raw': str(data)[:100]}


# ============ VALIDACIÓN ============
def validate_message(data: dict, stored_pin: str | None) -> tuple[bool, str]:
    """
    Valida un mensaje recibido de Firebase
    Returns: (válido, motivo_rechazo)
    """
    if not data or not isinstance(data, dict):
        return False, "Datos vacíos o inválidos"
    
    msg_type = data.get('type')
    if msg_type not in ['card', 'book']:
        if msg_type == 'idle':
            return False, "Mensaje idle, ignorar"
        return False, f"Tipo desconocido: {msg_type}"
    
    # Validar PIN si está disponible
    if stored_pin:
        received_pin = str(data.get('pin', '')).strip()
        if received_pin != stored_pin:
            log.warning(f"PIN inválido recibido: '{received_pin}' (esperado: '{stored_pin}')")
            return False, "PIN inválido"
    
    # Validar timestamp (evitar mensajes muy viejos > 5 minutos)
    ts = data.get('t', 0)
    if ts > 0:
        age = (time.time() * 1000) - ts
        if age > 5 * 60 * 1000:  # 5 minutos en ms
            return False, f"Mensaje obsoleto ({age/1000:.0f}s)"
    
    return True, "OK"


# ============ HUB PRINCIPAL ============
class SPCHub:
    def __init__(self, config: dict):
        self.config = config
        self.firebase = None
        self.serial_sender = None
        self.udp_sender = None
        self.running = False
        self.stats = {
            'received': 0,
            'forwarded': 0,
            'rejected': 0,
            'errors': 0,
            'start_time': datetime.now().isoformat(),
        }
        
    def setup(self):
        """Inicializa todos los componentes"""
        fb_url = self.config.get('firebase_url', '')
        if not fb_url:
            log.error("Firebase URL no configurada. Edita spc_config.json")
            return False
        
        self.firebase = FirebaseClient(fb_url)
        log.info(f"Firebase: {fb_url}")
        
        # Configurar senders según modo
        mode = self.config.get('mode', 'serial')
        
        if mode in ('serial', 'both'):
            self.serial_sender = SerialSender(
                self.config.get('serial_port', ''),
                self.config.get('serial_baud', 115200)
            )
            self.serial_sender.connect()
        
        if mode in ('wifi_udp', 'both'):
            esp_ip = self.config.get('esp32_ip', '')
            esp_port = self.config.get('esp32_port', 4210)
            if esp_ip:
                self.udp_sender = UDPSender(esp_ip, esp_port)
                self.udp_sender.connect()
            else:
                log.warning("ESP32 IP no configurada para modo WiFi")
        
        return True
    
    def process_message(self, data: dict):
        """Procesa y reenvía un mensaje"""
        self.stats['received'] += 1
        
        # Obtener PIN de Firebase
        stored_pin = self.firebase.get_pin() if self.firebase else None
        
        # Validar
        valid, reason = validate_message(data, stored_pin)
        if not valid:
            if reason != "Mensaje idle, ignorar":
                log.warning(f"Mensaje rechazado: {reason}")
                self.stats['rejected'] += 1
            return
        
        # Formatear para ESP32
        esp_data = format_for_esp32(data)
        log.info(f"→ ESP32: {json.dumps(esp_data, ensure_ascii=False)}")
        
        # Reenviar
        sent = False
        
        if self.serial_sender:
            if self.serial_sender.send(esp_data):
                sent = True
        
        if self.udp_sender:
            if self.udp_sender.send(esp_data):
                sent = True
        
        if sent:
            self.stats['forwarded'] += 1
            log.info(f"✓ Forwarded #{self.stats['forwarded']}: {data.get('type')} / {data.get('m','')}")
        else:
            self.stats['errors'] += 1
            log.error("No se pudo reenviar al ESP32")
    
    def run(self):
        """Bucle principal de polling"""
        if not self.setup():
            return
        
        self.running = True
        interval = self.config.get('poll_interval', 1.5)
        
        log.info("=" * 50)
        log.info("SPC HUB iniciado")
        log.info(f"Poll interval: {interval}s")
        log.info(f"Modo: {self.config.get('mode')}")
        log.info("Ctrl+C para detener")
        log.info("=" * 50)
        
        last_log_time = time.time()
        
        while self.running:
            try:
                # Poll Firebase
                data = self.firebase.get_input()
                
                if data and self.firebase.is_new_message(data):
                    self.process_message(data)
                
                # Log estadísticas cada 60s
                now = time.time()
                if now - last_log_time > 60:
                    log.info(f"Stats: recv={self.stats['received']} fwd={self.stats['forwarded']} "
                             f"rej={self.stats['rejected']} err={self.stats['errors']}")
                    last_log_time = now
                
                time.sleep(interval)
                
            except KeyboardInterrupt:
                break
            except Exception as e:
                log.error(f"Error en bucle principal: {e}")
                self.stats['errors'] += 1
                time.sleep(interval * 2)
        
        self.stop()
    
    def stop(self):
        """Detiene el HUB limpiamente"""
        self.running = False
        log.info("Deteniendo SPC HUB...")
        
        if self.serial_sender:
            self.serial_sender.close()
        if self.udp_sender:
            self.udp_sender.close()
        
        log.info(f"Stats finales: {json.dumps(self.stats, indent=2)}")
        log.info("SPC HUB detenido")


# ============ UTILIDADES CLI ============
def create_default_config():
    """Crea archivo de configuración por defecto"""
    config = DEFAULT_CONFIG.copy()
    save_config(config)
    print(f"✓ Configuración creada en: {CONFIG_FILE}")
    print("  Edita el archivo y configura:")
    print("  - firebase_url: URL de tu Firebase Realtime Database")
    print("  - serial_port: Puerto del ESP32 (vacío = auto-detectar)")
    print("  - mode: 'serial', 'wifi_udp' o 'both'")
    print("  - esp32_ip: IP del ESP32 (solo si mode='wifi_udp' o 'both')")


def test_connection(config: dict):
    """Prueba la conexión a Firebase"""
    fb_url = config.get('firebase_url', '')
    if not fb_url:
        print("✗ firebase_url no configurada")
        return
    
    print(f"Probando Firebase: {fb_url}")
    try:
        r = requests.get(f"{fb_url}/magic/config.json", timeout=5)
        if r.ok:
            data = r.json()
            print(f"✓ Firebase OK: {json.dumps(data, indent=2)}")
        else:
            print(f"✗ Firebase error: HTTP {r.status_code}")
    except Exception as e:
        print(f"✗ Firebase error: {e}")


def list_serial_ports():
    """Lista puertos seriales disponibles"""
    if not SERIAL_AVAILABLE:
        print("✗ pyserial no instalado: pip install pyserial")
        return
    
    ports = serial.tools.list_ports.comports()
    if not ports:
        print("No se encontraron puertos seriales")
        return
    
    print("Puertos seriales disponibles:")
    for p in ports:
        print(f"  {p.device:15} | {p.description}")


# ============ MAIN ============
if __name__ == '__main__':
    import argparse
    
    parser = argparse.ArgumentParser(description='SPC HUB – Raspberry Pi')
    parser.add_argument('--init', action='store_true', help='Crear configuración inicial')
    parser.add_argument('--test', action='store_true', help='Probar conexión Firebase')
    parser.add_argument('--ports', action='store_true', help='Listar puertos seriales')
    parser.add_argument('--firebase', type=str, help='URL Firebase (override)')
    parser.add_argument('--serial', type=str, help='Puerto serial (override)')
    parser.add_argument('--mode', type=str, choices=['serial', 'wifi_udp', 'both'], help='Modo de envío')
    args = parser.parse_args()
    
    if args.init:
        create_default_config()
        sys.exit(0)
    
    if args.ports:
        list_serial_ports()
        sys.exit(0)
    
    # Cargar configuración
    config = load_config()
    
    # Overrides de CLI
    if args.firebase:
        config['firebase_url'] = args.firebase
    if args.serial:
        config['serial_port'] = args.serial
    if args.mode:
        config['mode'] = args.mode
    
    if not os.path.exists(CONFIG_FILE):
        save_config(config)
    
    if args.test:
        test_connection(config)
        sys.exit(0)
    
    if not REQUESTS_AVAILABLE:
        print("ERROR: instala requests: pip install requests")
        sys.exit(1)
    
    # Iniciar HUB
    hub = SPCHub(config)
    try:
        hub.run()
    except KeyboardInterrupt:
        hub.stop()
