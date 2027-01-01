#!/bin/sh
# Hace una copia de la base y borra las viejas. La conexión sale de PGHOST, PGUSER, PGPASSWORD y PGDATABASE.
set -eu
umask 077 # las copias tienen datos personales
dir=${BACKUP_DIR:-/backups}
days=${BACKUP_KEEP_DAYS:-14}
file="$dir/tousapp-$(date -u +%Y%m%d-%H%M%S).dump"
trap 'rm -f "$file.tmp"' EXIT

pg_dump --format=custom --file="$file.tmp"
pg_restore --list "$file.tmp" >/dev/null # comprueba que el archivo se pueda leer
mv "$file.tmp" "$file"
# Solo se borra después de una copia nueva correcta.
find "$dir" -name 'tousapp-*.dump' -mtime +"$days" -delete
echo "Copia creada: $file"
