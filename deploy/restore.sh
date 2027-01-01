#!/bin/sh
# Pone en uso una copia de la base. La base actual no se borra: queda con otro nombre.
# Desde la carpeta del proyecto: sh deploy/restore.sh backups/tousapp-AAAAMMDD-HHMMSS.dump
set -eu
file=${1:?Indicá el archivo de la copia, por ejemplo backups/tousapp-20270101-030000.dump}
[ -r "$file" ] || { echo "No puedo leer $file. Las copias son de root: probá con sudo."; exit 1; }

db() { docker compose exec -T db "$@"; }
previous="tousapp_anterior_$(date -u +%Y%m%d_%H%M%S)"

printf 'La app va a usar los datos de %s. Escribí "restaurar" para seguir: ' "$file"
read -r answer
[ "$answer" = restaurar ] || { echo 'No se cambió nada.'; exit 1; }

# Primero se carga aparte: si la copia está mal, la app sigue con los datos de siempre.
db dropdb -U tousapp --if-exists tousapp_restore
db createdb -U tousapp tousapp_restore
db pg_restore -U tousapp -d tousapp_restore --single-transaction --no-owner < "$file"

# Pase lo que pase, se vuelve a levantar todo (y se aplican las migraciones que falten).
trap 'docker compose up -d' EXIT
docker compose stop api backup
db psql -U tousapp -d postgres -v ON_ERROR_STOP=1 --single-transaction \
  -c "ALTER DATABASE tousapp RENAME TO $previous" \
  -c "ALTER DATABASE tousapp_restore RENAME TO tousapp"
echo "Listo. La base anterior quedó como $previous."
