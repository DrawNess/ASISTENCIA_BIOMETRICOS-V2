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

echo "== 1/7  git pull =="
git pull --ff-only origin master

echo "== 2/7  dependencias =="
# Sin esto, un cambio de dependencias deja el build a medias y pm2 termina
# levantando el dist anterior. Hacen falta las devDependencies (nest, ng).
pnpm install --frozen-lockfile

echo "== 3/7  migraciones (idempotente) =="
pnpm --filter @asistencia/db migrate:deploy

echo "== 4/7  build api =="
# dist limpio: evita quedarse con artefactos de builds viejos o de otra herramienta
rm -rf apps/api/dist apps/receptor/dist
# El "..." arrastra las dependencias del workspace (libs/db, domain, shared).
# libs/db corre `prisma generate`: sin eso, tras cambiar el schema la api
# compila contra los tipos viejos y falla ("no existe en EmpleadoSelect").
pnpm --filter "@asistencia/api..." build
pnpm --filter "@asistencia/receptor..." build
# La api se compila a CommonJS (apps/api/tsconfig.json). Si el bundle saliera en
# ESM, Node lo rechaza con "Cannot use import statement outside of a module".
if head -c 400 apps/api/dist/main.js | grep -q '^import\|^import{'; then
  echo "ERROR: apps/api/dist/main.js quedo en ESM; se esperaba CommonJS." >&2
  exit 1
fi

echo "== 5/7  build web =="
pnpm --filter "@asistencia/web..." build

echo "== 6/7  publicar web en /var/www/asistencia =="
rsync -a --delete apps/web/dist/web/browser/ /var/www/asistencia/

echo "== 7/7  restart servicios (pm2) =="
pm2 restart asist-api asist-receptor

echo ""
echo "== OK: prod actualizado a $(git rev-parse --short HEAD) =="
