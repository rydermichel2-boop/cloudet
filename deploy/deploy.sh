#!/bin/sh
# Instala o actualiza tousapp. En el servidor, desde la carpeta del proyecto: sh deploy/deploy.sh
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] || { echo 'Falta .env. Corré primero: sudo sh deploy/setup-vps.sh +549...'; exit 1; }

# Baja la última versión (si la carpeta sigue una rama remota).
if [ -z "${CI:-}" ] && git rev-parse --abbrev-ref '@{u}' >/dev/null 2>&1; then git pull --ff-only; fi

# Antes de tocar la base, una copia (si ya está funcionando).
if [ -n "$(docker compose ps -q --status running backup)" ]; then docker compose exec -T backup sh /backup.sh; fi

fail() {
  docker compose logs --tail 40 migrate api || true
  echo "$1 Revisá los registros de arriba."
  exit 1
}
docker compose up -d --build --remove-orphans || fail 'Docker no pudo levantar la app.'

printf 'Esperando a la API'
tries=0
while [ "$tries" -lt 60 ]; do
  id=$(docker compose ps -q api)
  if [ -n "$id" ] && [ "$(docker inspect -f '{{.State.Health.Status}}' "$id")" = healthy ]; then
    echo
    docker compose ps
    # Las imágenes viejas se acumulan con cada actualización.
    docker image prune -f >/dev/null
    echo 'Listo.'
    exit 0
  fi
  printf .
  tries=$((tries + 1))
  sleep 3
done
echo
fail 'La API no quedó lista.'
