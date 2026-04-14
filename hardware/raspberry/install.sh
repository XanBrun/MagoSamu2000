#!/bin/bash
# SPC HUB – Script de instalación para Raspberry Pi
# Ejecutar como: bash install.sh

echo "================================"
echo "  SPC HUB – Instalación"
echo "================================"

# Actualizar sistema
echo "[1/5] Actualizando sistema..."
sudo apt update -q

# Python y pip
echo "[2/5] Instalando Python..."
sudo apt install -y python3 python3-pip python3-venv

# Crear entorno virtual
echo "[3/5] Creando entorno virtual..."
cd "$(dirname "$0")"
python3 -m venv venv
source venv/bin/activate

# Dependencias Python
echo "[4/5] Instalando dependencias..."
pip install requests pyserial

# Crear servicio systemd
echo "[5/5] Configurando servicio..."
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
SERVICE_FILE="/etc/systemd/system/spc-hub.service"

sudo tee $SERVICE_FILE > /dev/null << EOF
[Unit]
Description=SPC HUB – Sistema Profesional de Conexión
After=network.target
Wants=network-online.target

[Service]
Type=simple
User=$USER
WorkingDirectory=$SCRIPT_DIR
ExecStart=$SCRIPT_DIR/venv/bin/python3 $SCRIPT_DIR/spc_hub.py
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal
Environment=PYTHONUNBUFFERED=1

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable spc-hub.service

echo ""
echo "================================"
echo "  Instalación completa!"
echo ""
echo "  Edita la configuración:"
echo "  nano $SCRIPT_DIR/spc_config.json"
echo ""
echo "  Comandos del servicio:"
echo "  sudo systemctl start spc-hub   # Iniciar"
echo "  sudo systemctl stop spc-hub    # Detener"
echo "  sudo systemctl status spc-hub  # Estado"
echo "  journalctl -u spc-hub -f       # Ver logs"
echo ""
echo "  Prueba de conexión:"
echo "  source venv/bin/activate"
echo "  python3 spc_hub.py --test"
echo "================================"
