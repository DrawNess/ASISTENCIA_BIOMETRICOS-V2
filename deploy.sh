#!/usr/bin/env bash
# Deploy a produccion (VPS bare-metal): pull + migraciones + build + publicar web + restart.
# Uso en el VPS, desde la raiz del repo:
#     bash deploy.sh
# (si git pide passphrase de la llave, es la de tu deploy key)
set -euo pipefail
cd "$(dirname "$0")"

export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
if [ -s "$NVM_DIR/nvm.sh" ]; then
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh"
  # Siempre el Node default de nvm (el parchado), no el que quedo activo en una terminal abierta
  # antes de cambiarlo: pm2 levanta los servicios con este mismo Node (ecosystem.config.cjs).
  set +u; nvm use --silent default >/dev/null; set -u
fi
# pnpm llega por corepack y su acceso vive dentro de cada Node de nvm: con un Node nuevo no existe
# hasta activarlo (2026-10-27, tras pasar a 22.23.4: "pnpm: command not found" en el paso 2).
# corepack usa la version fija de "packageManager" (package.json).
command -v pnpm >/dev/null 2>&1 || corepack enable pnpm
# Cuando "packageManager" sube de version, corepack la descarga en el primer pnpm y en una terminal
# pregunta "Do you want to continue? [Y/n]": el deploy quedaria esperando.
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0
# pm2 tambien es de cada Node: sin el, el deploy compilaria todo y recien fallaria al reiniciar.
command -v pm2 >/dev/null 2>&1 || { echo "ERROR: pm2 no esta en Node $(node -v) (npm i -g pm2)" >&2; exit 1; }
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
# --chmod: nginx corre con otro usuario; un archivo que llegue con 600 (paso con logo-gemmatex.png el
# 2026-10-24: 403 en el login) no se ve. Asi todo lo publicado queda legible, pase lo que pase en dist/.
rsync -a --delete --chmod=D775,F664 --exclude=descargas --exclude=movil apps/web/dist/web/browser/ /var/www/asistencia/
# /descargas (APK, app.json y los videos) vive fuera del repo, en /srv/gemmatex/apps/descargas,
# y entra a la web por este enlace (ADR-083); el rsync lo excluye para no borrarlo.
[ -e /var/www/asistencia/descargas ] || ln -sfn /srv/gemmatex/apps/descargas /var/www/asistencia/descargas
# /movil es la app del celular como web instalable para iPhone (ADR-095): tambien fuera del repo,
# en /srv/gemmatex/apps/movil-web (la salida de `flutter build web --base-href /movil/`).
[ -e /var/www/asistencia/movil ] || ln -sfn /srv/gemmatex/apps/movil-web /var/www/asistencia/movil

echo "== 7/7  restart servicios (pm2) =="
# Se borran y se vuelven a crear desde ecosystem.config.cjs: asi toman el Node con el que corre
# pm2 (nvm default) y el .env de hoy. Con `pm2 restart --update-env` seguian con el Node con el que
# se crearon la primera vez (2026-10-26: 22.20.0, sin las correcciones de seguridad de octubre).
pm2 delete asist-api asist-receptor >/dev/null 2>&1 || true
pm2 start ecosystem.config.cjs
# Guarda el estado: si el servidor se reinicia, pm2 levanta esto y no una
# copia vieja (2026-10-01 la API volvio sin los datos del ERP por eso).
pm2 save

echo ""
echo "== OK: prod actualizado a $(git rev-parse --short HEAD) =="
