#!/usr/bin/env bash
# Instalación de CanCha Smart-Complex en un servidor Linux con Docker.
# Uso:   bash deploy/instalar.sh [dominio]
#   - Con dominio (ej. canchasmart.midominio.cl): https automático con Let's Encrypt.
#   - Sin dominio: usa <IP-publica>.sslip.io (https automático, sin comprar nada).
# Requisitos: puertos 80 y 443 libres y abiertos en el firewall del servidor.
set -euo pipefail
cd "$(dirname "$0")/.."

info() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m%s\033[0m\n' "$*"; }

if ! command -v docker >/dev/null 2>&1; then
  info "Docker no está instalado. Instalándolo (requiere sudo)..."
  curl -fsSL https://get.docker.com | sudo sh
  sudo usermod -aG docker "$USER" || true
  warn "Docker instalado. Si el siguiente paso falla por permisos, cierra la sesión SSH, vuelve a entrar y ejecuta de nuevo este script."
fi
DOCKER="docker"
if ! docker info >/dev/null 2>&1; then DOCKER="sudo docker"; fi

if [ -f .env ]; then
  info "Ya existe .env: se reutilizan las claves actuales (no se pierden datos)."
  # shellcheck disable=SC1091
  set -a; . ./.env; set +a
else
  DOMAIN_ARG="${1:-}"
  if [ -z "$DOMAIN_ARG" ]; then
    IP=$(curl -fsS https://api.ipify.org || true)
    if [ -z "$IP" ]; then echo "No se pudo detectar la IP pública. Ejecuta: bash deploy/instalar.sh tu-dominio"; exit 1; fi
    DOMAIN_ARG="${IP//./-}.sslip.io"
    warn "Sin dominio: se usará https://${DOMAIN_ARG}"
  fi
  rnd() { openssl rand -hex "$1" 2>/dev/null || head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }
  info "Generando claves aleatorias en .env ..."
  umask 077
  cat > .env <<ENV
# Generado por deploy/instalar.sh el $(date -Iseconds). NO subir a GitHub.
DOMAIN=${DOMAIN_ARG}
SITE_ADDRESS=${DOMAIN_ARG}
POSTGRES_PASSWORD=$(rnd 24)
JWT_SECRET=$(rnd 32)
QR_SECRET=$(rnd 32)
MQTT_API_PASSWORD=$(rnd 16)
MQTT_GEMELO_PASSWORD=$(rnd 16)
MQTT_ESP32_PASSWORD=$(rnd 16)
# Contraseñas de las cuentas de demostración (los botones de prueba del login usan estas):
SEED_OWNER_PASSWORD=Dueno2026!
SEED_STAFF_PASSWORD=Staff2026!
SEED_PLAYER_PASSWORD=Jugador2026!
ENV
  set -a; . ./.env; set +a
fi

info "Construyendo y levantando los servicios (la primera vez tarda varios minutos)..."
$DOCKER compose -f docker-compose.prod.yml up -d --build

info "Esperando que la API responda..."
for i in $(seq 1 60); do
  if $DOCKER compose -f docker-compose.prod.yml exec -T api wget -qO- http://localhost:4000/api/v1/health 2>/dev/null | grep -q '"db":"ok"'; then
    OK=1; break
  fi
  sleep 3
done
if [ "${OK:-0}" != "1" ]; then
  warn "La API no respondió a tiempo. Revisa: $DOCKER compose -f docker-compose.prod.yml logs api"
  exit 1
fi

info "LISTO. CanCha Smart-Complex está publicado:"
echo "   Web ........ https://${DOMAIN}"
echo "   Gemelo 3D .. https://${DOMAIN}/gemelo.html"
echo "   Celulares .. https://${DOMAIN}/#/celular   (QR para escanear)"
echo
SECRET=$($DOCKER compose -f docker-compose.prod.yml logs api 2>/dev/null | grep -o 'Secreto: [A-Z2-7]*' | head -1 || true)
if [ -n "$SECRET" ]; then
  echo "   Clave MFA del dueño (agregar en Google Authenticator): ${SECRET#Secreto: }"
else
  echo "   Clave MFA del dueño: ver '$DOCKER compose -f docker-compose.prod.yml logs api | grep Secreto' (solo se muestra la primera vez)."
fi
echo
echo "   El certificado https puede tardar 1-2 minutos en emitirse la primera vez."
echo "   Comandos útiles:"
echo "     Ver logs ..... $DOCKER compose -f docker-compose.prod.yml logs -f"
echo "     Detener ...... $DOCKER compose -f docker-compose.prod.yml down"
echo "     Actualizar ... git pull && bash deploy/instalar.sh"
