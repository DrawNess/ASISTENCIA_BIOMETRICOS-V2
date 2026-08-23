#!/usr/bin/env bash
# Backup de la base `asistencia` con rotacion.
#   bash tools/backup/backup-db.sh
# Funciona igual en dev (Postgres en Docker) y en el VPS (Postgres bare-metal):
# si el contenedor de la base esta corriendo usa pg_dump adentro; si no, usa el
# pg_dump del sistema contra DATABASE_URL.
# Config por variables (o .env): BACKUP_DIR (./backups), RETENCION_DIAS (14).
set -euo pipefail
cd "$(dirname "$0")/../.."

[ -f .env ] && { set -a; . ./.env; set +a; }

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENCION_DIAS="${RETENCION_DIAS:-14}"
CONTENEDOR="${BACKUP_CONTENEDOR:-asistencia-v2-db-1}"

mkdir -p "$BACKUP_DIR"
DESTINO="$BACKUP_DIR/asistencia_$(date +%F_%H%M%S).dump"

# -Fc: formato custom comprimido; se restaura con pg_restore
if docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$CONTENEDOR"; then
  docker exec "$CONTENEDOR" pg_dump -U asistencia -Fc asistencia > "$DESTINO"
else
  if [ -z "${DATABASE_URL:-}" ]; then
    echo "ERROR: sin contenedor de db y sin DATABASE_URL en el entorno/.env" >&2
    exit 1
  fi
  pg_dump "$DATABASE_URL" -Fc > "$DESTINO"
fi

# Un dump valido de esta base nunca es tan chico; corta antes de rotar si algo salio mal
BYTES=$(stat -c%s "$DESTINO")
if [ "$BYTES" -lt 10000 ]; then
  echo "ERROR: el dump quedo sospechosamente chico ($BYTES bytes): $DESTINO" >&2
  exit 1
fi

# Verificacion: que pg_restore pueda leer el indice del dump
if docker ps --format '{{.Names}}' 2>/dev/null | grep -qx "$CONTENEDOR"; then
  docker exec -i "$CONTENEDOR" pg_restore -l < "$DESTINO" > /dev/null
else
  pg_restore -l "$DESTINO" > /dev/null
fi

# Rotacion: se quedan los ultimos RETENCION_DIAS dias
find "$BACKUP_DIR" -name 'asistencia_*.dump' -mtime +"$RETENCION_DIAS" -delete

echo "OK $(date '+%F %T') backup $DESTINO ($((BYTES / 1024)) KB), retencion ${RETENCION_DIAS}d"
