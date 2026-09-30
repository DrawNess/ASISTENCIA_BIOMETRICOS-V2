// Intermediario SOLO PARA PRUEBAS de la integracion con ERPNext (docs/22, fase 1b).
//
// Las lecturas van al ERP real; las escrituras NO: se guardan en memoria y se
// superponen a las lecturas, como si el ERP las hubiera aceptado. Sirve para
// probar de punta a punta lo que la app escribe en el ERP sin escribir datos
// inventados alla. GET /__escrituras devuelve lo que la app intento escribir.
//
// Levantarlo (con la imagen de la API, que ya trae node) y apuntar la API del 8083:
//   docker run -d --name erp-proxy-prueba --network asistencia-erp_default \
//     -p 127.0.0.1:8099:8099 -v "$PWD/docker:/prueba:ro" --entrypoint node \
//     asistencia-erp-api /prueba/erp-proxy-prueba.mjs
//   docker network connect erpnext_frappe_network erp-proxy-prueba
//   ERP_URL=http://erp-proxy-prueba:8099 docker compose -p asistencia-erp \
//     -f docker/compose.yml -f docker/compose.erp.yml --env-file .env.erp up -d api
// Al terminar: `docker rm -f erp-proxy-prueba` y el mismo `up -d api` sin ERP_URL.
/* global process, URL, fetch, console */
import http from 'node:http';

const DESTINO = process.env.DESTINO || 'http://frontend-gemmatex-dev:8080';
const escrituras = []; // { metodo, ruta, cuerpo, cuando }
const encima = new Map(); // 'HR-EMP-00006' -> { cell_number: '...' }

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  let cuerpo = '';
  for await (const c of req) cuerpo += c;
  if (url.pathname === '/__escrituras') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(escrituras));
  }
  if (req.method !== 'GET') {
    const m = url.pathname.match(/^\/api\/resource\/Employee\/(.+)$/);
    const datos = cuerpo ? JSON.parse(cuerpo) : {};
    escrituras.push({ metodo: req.method, ruta: decodeURIComponent(url.pathname), cuerpo: datos, cuando: new Date().toISOString() });
    if (m) encima.set(decodeURIComponent(m[1]), { ...(encima.get(decodeURIComponent(m[1])) || {}), ...datos });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ data: { name: m ? decodeURIComponent(m[1]) : null, ...datos } }));
  }
  // Para superponer lo escrito hace falta el nombre de cada fila: se pide siempre y se saca si no lo pidieron.
  let sinNombre = false;
  if (url.pathname === '/api/resource/Employee' && url.searchParams.get('fields')) {
    const campos = JSON.parse(url.searchParams.get('fields'));
    if (!campos.includes('name')) { sinNombre = true; url.searchParams.set('fields', JSON.stringify(['name', ...campos])); }
  }
  const r = await fetch(DESTINO + url.pathname + url.search, { headers: { Authorization: req.headers.authorization || '', Accept: 'application/json' } });
  let texto = await r.text();
  if (r.ok && url.pathname === '/api/resource/Employee') {
    const j = JSON.parse(texto);
    for (const fila of j.data) {
      const extra = encima.get(fila.name);
      if (extra) for (const [k, v] of Object.entries(extra)) if (k in fila) fila[k] = v;
      if (sinNombre) delete fila.name;
    }
    texto = JSON.stringify(j);
  }
  res.writeHead(r.status, { 'Content-Type': 'application/json' });
  res.end(texto);
}).listen(8099, () => console.log('intermediario de prueba en 8099 →', DESTINO));
