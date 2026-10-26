// Los dos servicios de produccion para pm2 (ADR-004). Lo usa deploy.sh: borra y vuelve a crear los
// procesos desde aqui en cada deploy, asi toman el Node con el que corre pm2 (el `nvm default`) y
// el .env de hoy. Con `pm2 restart --update-env` los procesos seguian con el Node con el que se
// crearon la primera vez (2026-10-26: asist-api y asist-receptor en 22.20.0 con el 22.23.4, que
// trae las correcciones de seguridad de octubre, ya instalado y usado por los demas servicios).
const fs = require('node:fs');
const path = require('node:path');

const env = { NODE_ENV: 'production' };
for (const linea of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n')) {
  const m = linea.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
  if (!m || linea.trim().startsWith('#')) continue;
  env[m[1]] = m[2].replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
}

const comun = {
  cwd: __dirname,
  interpreter: process.execPath,
  env,
  autorestart: true,
  max_restarts: 10,
  restart_delay: 2000,
  time: true,
};

module.exports = {
  apps: [
    { name: 'asist-api', script: 'apps/api/dist/main.js', ...comun },
    { name: 'asist-receptor', script: 'apps/receptor/dist/main.js', ...comun },
  ],
};
