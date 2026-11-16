// Crea en una API de DESARROLLO la llave con la que el ERP de pruebas lee la app (ADR-118) y deja la clave y
// el secreto en un archivo con permisos 600, FUERA del repositorio. El secreto no se imprime.
//
//   node tools/llave-integracion/crear-llave-dev.cjs http://127.0.0.1:8085 "ERP de pruebas" ~/llave-erp-dev.txt
//
// Es lo mismo que hace el boton «Crear llave» de Configuracion → Integraciones; sirve para no copiar a mano.
// Trae todos los alcances: en la pantalla se le quitan los que no hagan falta.
const fs = require('fs');
const path = require('path');
const RAIZ = path.resolve(__dirname, '..', '..');
/** Lee una variable del .env de la raiz (o del que diga ENV_ARCHIVO) sin imprimirla. */
function delEnv(nombre, porDefecto) {
  const archivo = process.env.ENV_ARCHIVO || path.join(RAIZ, '.env');
  const m = new RegExp('^' + nombre + '=(.*)$', 'm').exec(fs.readFileSync(archivo, 'utf8'));
  const v = m ? m[1].trim().replace(/^"|"$/g, '') : '';
  if (!v && porDefecto === undefined) throw new Error('Falta ' + nombre + ' en ' + archivo);
  return v || porDefecto;
}
const ADMIN = delEnv('SEED_ADMIN_EMAIL', 'admin@gemmatex.com.bo');
const clave = delEnv('SEED_ADMIN_PASSWORD');
const [origen, nombre, archivo] = process.argv.slice(2);
if (!origen || !nombre || !archivo) { console.log('Uso: node crear-llave-dev.cjs <origen de la API> <nombre> <archivo de salida>'); process.exit(1); }
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origen)) { console.log('Solo contra una API local de desarrollo'); process.exit(1); }
const destino = path.resolve(archivo.replace(/^~(?=\/)/, process.env.HOME || '~'));
if (!path.relative(RAIZ, destino).startsWith('..')) { console.log('El archivo de la llave no puede quedar dentro del repositorio'); process.exit(1); }
if (fs.existsSync(destino)) { console.log('Ya existe', destino, '- no lo piso'); process.exit(1); }
const pw = clave;
(async () => {
  const B = origen + '/api/v1';
  const l = await fetch(B + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ADMIN, password: pw }) });
  if (l.status !== 200) throw new Error('login ' + l.status);
  const cookie = l.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const h = { 'Content-Type': 'application/json', Cookie: cookie };
  const lista = await (await fetch(B + '/integraciones/llaves', { headers: h })).json();
  if (lista.llaves.some((x) => x.nombre === nombre && x.estado === 'activa')) throw new Error('Ya hay una llave activa con ese nombre');
  const r = await fetch(B + '/integraciones/llaves', { method: 'POST', headers: h, body: JSON.stringify({ nombre, alcances: lista.alcances.map((a) => a.clave) }) });
  const j = await r.json();
  if (r.status !== 201) throw new Error('crear ' + r.status + ' ' + JSON.stringify(j).slice(0, 200));
  const texto = [
    `Llave de integracion de la app de Asistencia (DEV, ${origen})`,
    `Nombre: ${nombre}`,
    `Creada: ${j.llave.creada}`,
    `Puede leer: ${j.llave.alcances.join(', ')}`,
    '',
    `clave=${j.llave.clave}`,
    `secreto=${j.secreto}`,
    '',
    'Cabecera en cada pedido:  Authorization: token <clave>:<secreto>',
    'Rutas: /api/v1/integracion/...   (prueba: /api/v1/integracion/estado)',
    'El secreto no esta en ningun otro lado: si se pierde, se revoca la llave en',
    'Configuracion -> Integraciones y se crea otra.',
    '',
  ].join('\n');
  fs.writeFileSync(destino, texto, { mode: 0o600 });
  fs.chmodSync(destino, 0o600);
  // Comprueba que funciona, sin mostrar el secreto.
  const e = await fetch(B + '/integracion/estado', { headers: { Authorization: `token ${j.llave.clave}:${j.secreto}` } });
  console.log('llave creada:', j.llave.clave, '| estado', e.status, '| archivo', destino);
})().catch((e) => { console.log('FALLO', e.message); process.exit(1); });
