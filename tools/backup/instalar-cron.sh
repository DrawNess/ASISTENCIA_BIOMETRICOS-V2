#!/usr/bin/env bash
# Programa el backup diario a las 02:30 en el crontab del usuario actual.
#   bash tools/backup/instalar-cron.sh
# Idempotente: si la entrada ya existe no la duplica.
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
LINEA="30 2 * * * cd $RAIZ && bash tools/backup/backup-db.sh >> backups/backup.log 2>&1"

if crontab -l 2>/dev/null | grep -qF "tools/backup/backup-db.sh"; then
  echo "Ya estaba programado:"
else
  (crontab -l 2>/dev/null; echo "$LINEA") | crontab -
  echo "Programado:"
fi
crontab -l | grep "tools/backup/backup-db.sh"
