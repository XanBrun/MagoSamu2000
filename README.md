# 🎩 SPC – Sistema Profesional de Conexión

Sistema de mentalismo profesional con PWA + Firebase + Raspberry Pi + ESP32.

## URLs del Sistema

| Interfaz | URL | Descripción |
|----------|-----|-------------|
| **Cómplice (PWA)** | `/` | Interfaz principal del cómplice |
| **Admin** | `/admin` | Panel de administración |
| **Monitor** | `/monitor` | Vista de monitorización en tiempo real |

## Arquitectura

```
[Cómplice PWA] → [Firebase RTDB] → [Raspberry Pi HUB] → [ESP32 / Reloj]
                       ↑
                [Admin Panel]
```

## Características Implementadas

### ✅ PWA Cómplice (`/`)
- Pantalla de login con PIN validado contra Firebase
- Selector de cartas (palo + valor, baraja Bicycle, 52 cartas)
- Modos de envío: Ciudad / País / Provincia / Película
- Libro blanco (texto libre o URL)
- Vista "Último enviado"
- **Instalable como PWA** (manifest + service worker)
- Funciona offline (cache service worker)
- Vibración haptica al enviar

### ✅ Panel Admin (`/admin`)
- Configuración de Firebase URL
- Inicialización automática de Firebase con 52 cartas
- Editor de base de datos de cartas
- Cambio de PIN dinámico
- Cambio de modo (live/test/off)
- Monitor en tiempo real (polling cada 5s)
- Export/Import de cartas en JSON

### ✅ Monitor (`/monitor`)
- Visualización grande del último mensaje recibido
- Actualización automática cada 2s
- Diseño optimizado para pantalla/proyector

### ✅ Backend Hono (Cloudflare Workers)
- Sirve las 3 interfaces HTML
- Proxy API para Firebase (con header `X-Firebase-URL`)
- Datos iniciales: 52 cartas con ciudades, países, provincias, películas

### ✅ Raspberry Pi HUB (`hardware/raspberry/`)
- `spc_hub.py` – Script Python de polling Firebase
- Validación de PIN antes de reenviar
- Reenvío al ESP32 por **Serial (USB)** o **WiFi UDP**
- Auto-detección de puerto serial del ESP32
- Gestión de errores y reconexión automática
- Servicio systemd incluido

### ✅ ESP32 – Waveshare AMOLED (`hardware/esp32/spc_watch_waveshare/`)
- Display AMOLED 410×502 px
- LovyanGFX para renderizado
- Pantallas para: Ciudad / País / Provincia / Película / Libro
- Indicador de conexión, timestamp

### ✅ ESP32 – LilyGO T-Watch 2020 (`hardware/esp32/spc_watch_lilygo/`)
- Display TFT 240×240 px
- Compatible TTGO TWatch Library
- Soporte Serial + WiFi UDP
- Mismas pantallas de display

## Base de Datos de Cartas

Estructura Firebase en `/magic/cards/{1..52}`:
```json
{
  "ciudad": { "nombre": "Sydney", "lat": -33.87, "lng": 151.21 },
  "pais": { "nombre": "Australia", "monumento": "Ópera de Sídney", "lat": -33.86, "lng": 151.22 },
  "provincia": "Sevilla",
  "pelicula": "Gladiator",
  "actor": "Russell Crowe"
}
```

Índice de cartas (orden Bicycle):
- **1-13**: ♠ As→K (Spades)
- **14-26**: ♥ As→K (Hearts)
- **27-39**: ♣ As→K (Clubs)
- **40-52**: ♦ As→K (Diamonds)

## JSON Universal (Firebase `/magic/input`)

```json
{
  "type": "card",
  "c": "4H",
  "i": 17,
  "m": "ciudad",
  "data": { "nombre": "Sydney", "lat": -33.87, "lng": 151.21 },
  "pin": "1234",
  "t": 1710000000
}
```

## Configuración Inicial

### 1. Firebase
1. Crear proyecto en [Firebase Console](https://console.firebase.google.com/)
2. Habilitar **Realtime Database** (modo test o con reglas)
3. Copiar la URL del RTDB: `https://xxx-default-rtdb.firebaseio.com`

### 2. Reglas Firebase RTDB (para producción)
```json
{
  "rules": {
    "magic": {
      ".read": true,
      ".write": true
    }
  }
}
```

### 3. PWA – Primer uso
1. Abrir la URL del cómplice en el móvil
2. Introducir la URL de Firebase (solo la primera vez, se guarda)
3. Introducir PIN (por defecto `1234` tras inicializar)
4. En Admin `/admin`, hacer clic en **🚀 Inicializar Firebase**

### 4. Raspberry Pi
```bash
cd hardware/raspberry/
bash install.sh              # Instalar dependencias y servicio
nano spc_config.json         # Configurar firebase_url y serial_port
python3 spc_hub.py --test    # Probar conexión
sudo systemctl start spc-hub # Iniciar servicio
journalctl -u spc-hub -f     # Ver logs
```

### 5. ESP32 Waveshare AMOLED
- Instalar LovyanGFX desde Library Manager
- Instalar ArduinoJson v6+
- Abrir `hardware/esp32/spc_watch_waveshare/spc_watch_waveshare.ino`
- Ajustar pines según tu board exacta
- Flashear y conectar USB a Raspberry Pi

### 6. ESP32 LilyGO T-Watch
- Instalar TTGO TWatch Library + ArduinoJson
- Abrir `hardware/esp32/spc_watch_lilygo/spc_watch_lilygo.ino`
- Configurar `USE_WIFI_UDP`, `WIFI_SSID`, `WIFI_PASSWORD` si usa WiFi
- Flashear

## Seguridad

| Característica | Implementación |
|---|---|
| PIN dinámico | Almacenado en Firebase `/magic/config/pin` |
| Validación | Raspberry valida PIN antes de reenviar |
| Cambio en directo | Desde panel Admin sin reiniciar |
| Anti-replay | Validación por timestamp (descartar >5min) |
| Auto-caducidad | PIN no hardcodeado en firmware |

## Estructura del Proyecto

```
webapp/
├── src/index.tsx              # Hono backend (todas las páginas + API)
├── public/
│   ├── static/
│   │   ├── style.css          # CSS global (tema oscuro dorado)
│   │   ├── app-complice.js    # Lógica PWA cómplice
│   │   ├── app-admin.js       # Lógica panel admin
│   │   └── app-monitor.js     # Lógica monitor
│   ├── icons/                 # Iconos PWA
│   ├── manifest.json          # Manifest PWA
│   └── sw.js                  # Service Worker
├── hardware/
│   ├── raspberry/
│   │   ├── spc_hub.py         # HUB Python Raspberry Pi
│   │   ├── spc_config.json    # Configuración
│   │   └── install.sh         # Script instalación
│   └── esp32/
│       ├── spc_watch_waveshare/ # ESP32 Waveshare AMOLED 2.06"
│       └── spc_watch_lilygo/    # LilyGO T-Watch 2020 V1
├── ecosystem.config.cjs       # PM2 config
└── wrangler.jsonc             # Cloudflare config
```

## Deployment (Cloudflare Pages)

```bash
npm run build
npx wrangler pages deploy dist --project-name spc-webapp
```

Para configurar Firebase URL en producción:
```bash
npx wrangler pages secret put FIREBASE_URL --project-name spc-webapp
```

## Plataforma

- **Frontend/Backend**: Cloudflare Pages + Hono
- **Base de datos**: Firebase Realtime Database
- **HUB**: Python 3 en Raspberry Pi
- **Dispositivo mago**: ESP32 (Waveshare AMOLED o LilyGO T-Watch)
- **Estado**: ✅ Activo en sandbox

## Flujo de Espectáculo

1. 🃏 Espectador elige carta
2. 📱 Cómplice selecciona carta + modo en PWA y pulsa ENVIAR
3. ☁️ Firebase recibe el dato instantáneamente
4. 🍓 Raspberry Pi detecta cambio (poll cada 1.5s)
5. 🔐 Valida PIN → reenvía al ESP32
6. ⌚ ESP32/Reloj muestra el dato al mago
7. 🎭 Mago revela el dato dramáticamente
