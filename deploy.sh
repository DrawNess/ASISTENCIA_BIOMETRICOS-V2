#!/usr/bin/env bash
# Deploy a produccion (VPS bare-metal): pull + migraciones + build + publicar web + restart.
# Uso en el VPS, desde la raiz del repo:
#     bash deploy.sh
# (si git pide passphrase de la llave, es la de tu deploy key)
set -euo pipefail
cd "$(dirname "$0")"

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
# shellcheck disable=SC1091
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh"
# Carga DATABASE_URL y demas para prisma migrate
[ -f .env ] && { set -a; . ./.env; set +a; }

echo "== 1/6  git pull =="
git pull --ff-only origin master

echo "== 2/6  migraciones (idempotente) =="
pnpm --filter @asistencia/db migrate:deploy

echo "== 3/6  build api =="
pnpm --filter @asistencia/api build

echo "== 4/6  build web =="
pnpm --filter @asistencia/web build

echo "== 5/6  publicar web en /var/www/asistencia =="
rsync -a --delete apps/web/dist/web/browser/ /var/www/asistencia/

echo "== 6/6  restart servicios (pm2) =="
pm2 restart asist-api asist-receptor

echo ""
echo "== OK: prod actualizado a $(git rev-parse --short HEAD) =="
