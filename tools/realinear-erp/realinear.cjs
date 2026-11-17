// Realinear lo guardado en una API de DESARROLLO con su ERP, despues de que el ERP se restauro o se
// reemplazo por una copia (ADR-121). Sin --aplicar SOLO LEE: guarda el informe y muestra el resumen.
//
//   node tools/realinear-erp/realinear.cjs http://127.0.0.1:8085 ~/Documents/APP-ASISTENCIA/integracion/realinear
//   node tools/realinear-erp/realinear.cjs http://127.0.0.1:8085 ~/Documents/APP-ASISTENCIA/integracion/realinear --aplicar
//   node tools/realinear-erp/realinear.cjs http://127.0.0.1:8085 ~/Documents/APP-ASISTENCIA/integracion/realinear --aplicar --solo saldos,marcas
//   … --reemplazar-dias   los dias que estan en los dos lados con distinto contenido se reescriben con lo de la app
//                         (sin esto quedan como los tiene el ERP)
//
// Es la misma ruta de la API (POST /integraciones/erpnext/realinear). El informe completo queda en un
// archivo FUERA del repositorio: trae nombres de personas.
//
// En PRODUCCION lo corre quien administra la app, con su propia cuenta, que llega por variables de
// entorno y no se guarda en ningun lado (el espacio adelante evita que quede en el historial):
//    PW_EMAIL=... PW_CLAVE=... node tools/realinear-erp/realinear.cjs https://<app> <carpeta> --produccion
//    … lo mismo con --aplicar, solo despues de mirar la lista en seco.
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
const [origen, carpeta, ...resto] = process.argv.slice(2);
const aplicar = resto.includes('--aplicar');
const produccion = resto.includes('--produccion');
const reemplazarDias = resto.includes('--reemplazar-dias');
const solo = resto.includes('--solo') ? String(resto[resto.indexOf('--solo') + 1] ?? '').split(',').filter(Boolean) : null;
if (!origen || !carpeta) { console.log('Uso: node realinear.cjs <origen de la API> <carpeta del informe> [--aplicar]'); process.exit(1); }
if (produccion) {
  if (!/^https:\/\/[^/]+$/.test(origen)) { console.log('En producción, la dirección https de la app, sin barra al final'); process.exit(1); }
  if (!process.env.PW_EMAIL || !process.env.PW_CLAVE) { console.log('Faltan PW_EMAIL y PW_CLAVE: la cuenta de quien administra la app'); process.exit(1); }
} else if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origen)) {
  console.log('Solo contra una API local de desarrollo (para producción, --produccion)');
  process.exit(1);
}
// Cloudflare rechaza a los clientes sin navegador declarado.
const NAVEGADOR = { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' };
const cuenta = () =>
  produccion
    ? { email: process.env.PW_EMAIL, password: process.env.PW_CLAVE }
    : { email: delEnv('SEED_ADMIN_EMAIL', 'admin@gemmatex.com.bo'), password: delEnv('SEED_ADMIN_PASSWORD') };
const destino = path.resolve(carpeta.replace(/^~(?=\/)/, process.env.HOME || '~'));
if (!path.relative(RAIZ, destino).startsWith('..')) { console.log('El informe no puede quedar dentro del repositorio'); process.exit(1); }

(async () => {
  const B = origen + '/api/v1';
  const l = await fetch(B + '/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...NAVEGADOR },
    body: JSON.stringify(cuenta()),
  });
  if (!l.ok) throw new Error('No se pudo entrar a la API: HTTP ' + l.status);
  const cookie = (l.headers.getSetCookie?.() ?? [l.headers.get('set-cookie')]).map((c) => String(c).split(';')[0]).join('; ');
  const r = await fetch(B + '/integraciones/erpnext/realinear', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie, ...NAVEGADOR },
    body: JSON.stringify({ aplicar, reemplazarDias, ...(solo ? { partes: solo } : {}) }),
    signal: AbortSignal.timeout(15 * 60_000),
  });
  const cuerpo = await r.json().catch(() => null);
  if (!r.ok) throw new Error('La API respondió ' + r.status + ': ' + (cuerpo?.message ?? ''));
  fs.mkdirSync(destino, { recursive: true });
  const sello = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const archivo = path.join(destino, `realinear-${aplicar ? 'aplicado' : 'en-seco'}-${sello}.json`);
  fs.writeFileSync(archivo, JSON.stringify(cuerpo, null, 1));
  const { saldos: s, licencias: li, dias: d, marcas: m } = cuerpo;
  console.log(aplicar ? 'APLICADO: ' + cuerpo.aplicado.join(', ') : 'EN SECO (no se escribió nada)', '·', cuerpo.compania, '· cuenta del ERP:', cuerpo.usuarioErp);
  console.log('prendido:', JSON.stringify(cuerpo.prendido));
  console.log(`saldos    app ${s.enLaApp} | ERP ${s.enElErp} | emparejadas ${s.emparejadas} | apuntaban a otro documento ${s.apuntabanAOtroDocumento} | plan ${JSON.stringify(s.plan)}`);
  for (const c of s.cambios) console.log('   ', c.que, c.persona, c.nombre ?? '', c.documento ?? '', 'ERP', JSON.stringify(c.erp), '→ app', JSON.stringify(c.app), c.motivo ?? '');
  console.log(`licencias app ${li.enLaApp} | ERP ${li.enElErp} (de la app ${li.delErpQueCreoLaApp}) | emparejadas ${li.emparejadas} | apuntaban a otro documento ${li.apuntabanAOtroDocumento} | plan ${JSON.stringify(li.plan)}`);
  for (const c of li.cambios) console.log('   ', c.que, 'permiso', c.permiso, c.persona, c.desde, c.hasta, 'ERP', c.erp, '→ app', c.app);
  for (const c of li.sinDocumentoQueSeConservan ?? []) console.log('    se conserva sin documento: permiso', c.permiso, c.persona, '(' + c.estado + ')');
  console.log(`días      guardados ${d.enLaApp} | ERP ${d.enElErp} | emparejados ${d.emparejadas} | apuntaban a otro documento ${d.apuntabanAOtroDocumento}`);
  console.log('    plan', JSON.stringify({ ...d.plan, omitidos: undefined }), '| difieren en', JSON.stringify(d.difieren));
  console.log('    distintos en los dos lados:', d.distintos, '→', d.conLosDistintos, '(--reemplazar-dias para reescribirlos)');
  console.log('    chocan con una licencia del ERP que la app no conoce (no se mandan):', d.chocanConUnaLicenciaDelErp);
  for (const x of d.porMes) console.log('   ', x.mes, 'mandar', x.mandar, '| distinto', x.distinto, '| sobra', x.sobra, '| licencia en el ERP', x.licenciaEnElErp);
  console.log(`marcas    app ${m.enLaApp} | ERP ${m.enElErp} | ya están ${m.yaEstanEnElErp} | por mandar ${m.porMandar} (${m.primeraPorMandar} … ${m.ultimaPorMandar}) | del ERP que la app no tiene ${m.delErpQueLaAppNoTiene}`);
  const mio = (m.sobrantes ?? []).filter((x) => x.deLaApp);
  console.log(`lo que el ERP tiene y la app no (creado por la app): ${mio.length} marcas, ${(li.sobrantes ?? []).length} licencias, ${(s.sobrantes ?? []).length} asignaciones · se decide en Integraciones → Diferencias con el ERP`);
  for (const x of mio.slice(0, 10)) console.log('   ', x.nombre, x.persona, x.personaNombre ?? '', x.hora, x.equipo ?? '');
  if (cuerpo.decidido) console.log('decidido:', JSON.stringify({ marcas: { borradas: cuerpo.decidido.marcas.borradas, traidas: cuerpo.decidido.marcas.traidas }, licencias: cuerpo.decidido.licencias.anuladas, saldos: cuerpo.decidido.saldos.anuladas }));
  console.log('informe completo:', archivo);
})().catch((e) => { console.log('FALLÓ:', e.message); process.exit(1); });
