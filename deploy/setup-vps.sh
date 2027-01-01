#!/bin/sh
# Prepara un VPS con Ubuntu (pensado para 24.04): Docker, firewall, actualizaciones de seguridad,
# swap y el archivo .env con claves nuevas. Se puede correr más de una vez.
# Uso, desde la carpeta del proyecto: sudo sh deploy/setup-vps.sh +549XXXXXXXXXX
set -eu
[ "$(id -u)" = 0 ] || { echo 'Corré este guion con sudo.'; exit 1; }
cd "$(dirname "$0")/.."
. /etc/os-release
[ "$ID" = ubuntu ] || { echo "Este guion es para Ubuntu (acá hay $PRETTY_NAME)."; exit 1; }

# Tu número: el que va a entrar como dueño de la app. Solo hace falta la primera vez.
phone=$(printf %s "${1:-}" | tr -d ' ().-')
if [ ! -f .env ]; then
  if ! printf %s "$phone" | grep -Eq '^\+549?0?[1-8][0-9]{9}$' &&
     ! { printf %s "$phone" | grep -Eq '^\+[1-9][0-9]{7,14}$' && [ "${phone#+54}" = "$phone" ]; }; then
    echo 'Pasá tu número con código de país: sudo sh deploy/setup-vps.sh +54911XXXXXXXX'
    exit 1
  fi
fi

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl git openssl ufw fail2ban unattended-upgrades

# Docker desde su repositorio oficial: https://docs.docker.com/engine/install/ubuntu/
if ! docker compose version >/dev/null 2>&1; then
  for old in docker.io docker-compose docker-compose-v2 docker-doc podman-docker containerd runc; do
    apt-get remove -y "$old" >/dev/null 2>&1 || true
  done
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  cat > /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: ${UBUNTU_CODENAME:-$VERSION_CODENAME}
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi
systemctl enable --now docker fail2ban

# Actualizaciones de seguridad automáticas.
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades

# Firewall: primero se permite SSH, para no quedarse afuera.
ssh_port=$(sshd -T 2>/dev/null | awk '$1 == "port" { print $2; exit }')
ufw allow "${ssh_port:-22}/tcp"
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

# Swap, para que compilar la web no se quede sin memoria en un servidor chico.
if [ -z "$(swapon --noheadings)" ]; then
  if fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile; then
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  else
    echo 'Aviso: no se pudo crear el swap; se sigue sin él.'
  fi
fi

if [ ! -f .env ]; then
  (umask 077; cat > .env <<EOF
# Creado por deploy/setup-vps.sh. Guardá una copia fuera del servidor y no la subas al repositorio.
POSTGRES_PASSWORD=$(openssl rand -hex 24)
AUTH_SECRET=$(openssl rand -hex 32)
# Sin esta clave no se pueden leer los mensajes guardados.
MESSAGE_ENCRYPTION_KEY=$(openssl rand -hex 32)
ADMIN_PHONES=$phone
# console: los códigos salen en los registros (solo para probar). twilio: SMS reales.
SMS_MODE=console

# Para publicar, completá y sacá los # (ver DESPLIEGUE.md):
# SITE_ADDRESS=tu-dominio.com
# COMPOSE_FILE=compose.yaml:compose.prod.yaml
# TWILIO_ACCOUNT_SID=
# TWILIO_API_KEY_SID=
# TWILIO_API_KEY_SECRET=
# TWILIO_FROM=
EOF
  )
  echo 'Se creó .env con claves nuevas.'
fi
echo 'Servidor preparado. Ahora: sh deploy/deploy.sh'
