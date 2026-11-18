// Prueba de punta a punta de la llave de integracion (ADR-118) contra una API de DESARROLLO.
//
//   node tools/llave-integracion/prueba-llave.cjs http://127.0.0.1:8082     (la API del entorno de siempre, web en 8081)
//   node tools/llave-integracion/prueba-llave.cjs http://127.0.0.1:8085     (la API del entorno con ERPNext, web en 8083)
//
// Entra como el admin de dev (SEED_ADMIN_EMAIL y SEED_ADMIN_PASSWORD del .env de la raiz; no se imprimen),
// crea dos llaves «PRUEBA-LLAVE …», comprueba todo y las revoca. El secreto vive solo en memoria.
// Despues se borran las filas de prueba con limpiar.sql. No correr contra produccion: crea y revoca llaves.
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
const ORIGEN = process.argv[2] || 'http://127.0.0.1:8082';
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(ORIGEN)) { console.log('Solo contra una API local de desarrollo'); process.exit(1); }
const BASE = ORIGEN + '/api/v1';
let cookie = '';
let mal = 0, bien = 0;
function ver(nombre, ok, detalle = '') {
  if (ok) bien++; else mal++;
  console.log(ok ? 'ok ' : 'MAL', nombre, detalle ? '| ' + detalle : '');
}
async function pedir(metodo, ruta, { cuerpo, cabeceras = {}, conCookie = false } = {}) {
  const r = await fetch(BASE + ruta, { method: metodo, headers: { ...(cuerpo !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(conCookie ? { Cookie: cookie } : {}), ...cabeceras }, body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined });
  const buf = Buffer.from(await r.arrayBuffer());
  let j = null; try { j = JSON.parse(buf.toString('utf8')); } catch {}
  return { estado: r.status, j, buf, r };
}
const admin = (m, ruta, cuerpo) => pedir(m, ruta, { cuerpo, conCookie: true });
// Fechas relativas a hoy, para que la prueba sirva cualquier dia.
const dia = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const D = dia(-14), H = dia(-1);
const P_DESDE = dia(-75), P_HASTA = dia(15);
const V_DESDE = dia(30), V_HASTA = dia(32);
const clavesDe = (o) => Object.keys(o ?? {}).sort().join(',');
function soloEstas(o, permitidas) { return Object.keys(o ?? {}).filter((k) => !permitidas.includes(k)); }

(async () => {
  const x = await pedir('POST', '/auth/login', { cuerpo: { email: ADMIN, password: clave } });
  if (x.estado !== 200) throw new Error('login ' + x.estado);
  cookie = x.r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const bearer = x.j.token;

  // ---------- Crear ----------
  const c1 = await admin('POST', '/integraciones/llaves', { nombre: 'PRUEBA-LLAVE parcial', alcances: ['asistencia', 'permisos'] });
  ver('crear llave', c1.estado === 201 && /^asis_[0-9a-f]{24}$/.test(c1.j?.llave?.clave ?? '') && /^[A-Za-z0-9_-]{43}$/.test(c1.j?.secreto ?? ''), String(c1.estado));
  const L = { id: c1.j.llave.id, clave: c1.j.llave.clave, secreto: c1.j.secreto };
  const tok = (c = L.clave, s = L.secreto) => ({ Authorization: `token ${c}:${s}` });
  const con = (ruta, cab = tok()) => pedir('GET', ruta, { cabeceras: cab });

  const lista = await admin('GET', '/integraciones/llaves');
  const enLista = lista.j.llaves.find((l) => l.id === L.id);
  ver('la lista no trae ni el secreto ni su hash', lista.estado === 200 && !JSON.stringify(lista.j).includes(L.secreto) && !/secreto/i.test(clavesDe(enLista)), clavesDe(enLista));
  ver('crear sin alcances o con uno inventado se rechaza', (await admin('POST', '/integraciones/llaves', { nombre: 'PRUEBA-LLAVE x', alcances: [] })).estado === 400 && (await admin('POST', '/integraciones/llaves', { nombre: 'PRUEBA-LLAVE x', alcances: ['todo'] })).estado === 400);

  // ---------- Sin llave o con una mala: 401 ----------
  const malas = [
    ['sin cabecera', {}],
    ['secreto incorrecto', tok(L.clave, 'A'.repeat(43))],
    ['clave que no existe', tok('asis_' + '0'.repeat(24), L.secreto)],
    ['otro esquema (Bearer con la llave)', { Authorization: `Bearer ${L.clave}:${L.secreto}` }],
    ['Basic', { Authorization: 'Basic ' + Buffer.from(`${L.clave}:${L.secreto}`).toString('base64') }],
    ['secreto cortado', tok(L.clave, L.secreto.slice(0, 42))],
    ['la sesion del admin por Bearer', { Authorization: `Bearer ${bearer}` }],
  ];
  for (const [n, cab] of malas) { const r = await con('/integracion/estado', cab); ver('401: ' + n, r.estado === 401, String(r.estado)); }
  const conCookieAdmin = await pedir('GET', `/integracion/reportes?desde=${H}&hasta=${H}`, { conCookie: true });
  ver('401: la cookie del admin no abre /integracion', conCookieAdmin.estado === 401, String(conCookieAdmin.estado));

  // ---------- La llave no abre el resto de la API ----------
  for (const ruta of ['/auth/me', `/reportes?desde=${H}&hasta=${H}`, '/empleados', '/permisos/historial', '/adelantos', '/usuarios', '/integraciones/llaves', '/integraciones/erpnext', '/config/feriados']) {
    const r = await con(ruta); ver('la llave no abre ' + ruta.split('?')[0], r.estado === 401, String(r.estado));
  }
  const escribir = await pedir('POST', '/integraciones/llaves', { cuerpo: { nombre: 'PRUEBA-LLAVE intrusa', alcances: ['asistencia'] }, cabeceras: tok() });
  ver('la llave no crea otra llave', escribir.estado === 401, String(escribir.estado));

  // ---------- Solo lectura ----------
  for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const r = await pedir(m, `/integracion/reportes?desde=${H}&hasta=${H}`, { cuerpo: m === 'DELETE' ? undefined : {}, cabeceras: tok() });
    ver(`${m} en /integracion no existe`, r.estado === 404, String(r.estado));
  }

  // ---------- Con la llave ----------
  const est = await con('/integracion/estado');
  ver('estado', est.estado === 200 && est.j.ok === true && est.j.alcances.join() === 'asistencia,permisos' && clavesDe(est.j) === 'alcances,hora,llave,ok', JSON.stringify(est.j).slice(0, 120));

  // ---------- Catalogo de permisos que el ERP puede definir (ADR-119) ----------
  const cat = await con('/integracion/permisos/catalogo');
  const claves = (cat.j?.permisos ?? []).map((p) => p.clave);
  ver('catalogo de permisos: roles y permisos con su valor de fabrica', cat.estado === 200 && cat.j.roles.length === 4 && claves.length >= 25 && cat.j.permisos.every((p) => soloEstas(p, ['clave', 'grupo', 'etiqueta', 'descripcion', 'planilla', 'deFabrica']).length === 0 && cat.j.roles.every((r) => typeof p.deFabrica[r.clave] === 'boolean')), `${claves.length} permisos`);
  ver('catalogo de permisos: sin el grupo Sistema ni lo que tiene candado', cat.j?.permisos?.every((p) => p.grupo !== 'Sistema') && !claves.some((c) => ['permisos.aprobar', 'usuarios.gestionar', 'configuracion.gestionar', 'permisos.configurar', 'sueldos.ver', 'integraciones.gestionar', 'auditoria.ver'].includes(c)));
  ver('catalogo de permisos: marca los que cambian la planilla', cat.j?.permisos?.filter((p) => p.planilla).length >= 5 && cat.j.permisos.find((p) => p.clave === 'adelantos.aprobar')?.planilla === true && cat.j.permisos.find((p) => p.clave === 'tareas.equipo')?.planilla === false);
  for (const [ruta, alcance] of [['/integracion/empleados', 'personal'], ['/integracion/permisos/actual', 'personal'], ['/integracion/adelantos', 'adelantos'], ['/integracion/vacaciones', 'vacaciones'], ['/integracion/marcas-fuera/1', 'marcas_celular'], ['/integracion/marcas-fuera/1/foto', 'marcas_celular'], ['/integracion/horarios/semanales', 'horarios'], ['/integracion/config/reglas', 'horarios'], ['/integracion/config/feriados', 'horarios']]) {
    const r = await con(ruta); ver(`403 sin el alcance ${alcance}: ${ruta}`, r.estado === 403, String(r.estado));
  }

  // Todos los alcances
  const todos = lista.j.alcances.map((a) => a.clave);
  const cambio = await admin('PUT', `/integraciones/llaves/${L.id}/alcances`, { alcances: todos });
  ver('cambiar alcances', cambio.estado === 200 && cambio.j.alcances.length === todos.length, String(cambio.estado));

  const rep = await con(`/integracion/reportes?desde=${D}&hasta=${H}`);
  const repWeb = await admin('GET', `/reportes?desde=${D}&hasta=${H}`);
  const P_EMP = ['empleadoId', 'erpEmpleado', 'pin', 'nombre', 'sucursal', 'area', 'cargo', 'dias'];
  const P_DIA = ['fecha', 'laborable', 'feriadoNombre', 'permiso', 'permisoTipo', 'permisoParcial', 'nMarcas', 'turnoNombre', 'revisar', 'retrasoMin', 'saleTempranoMin', 'regresoTardeAlmuerzoMin', 'saleTempranoAlmuerzoMin', 'horasTrabajadas', 'horasEsperadas', 'horasFaltantes', 'extrasHoras', 'asignaciones', 'delCelular', 'huerfanas'];
  let extra = new Set(), distinto = 0, dias = 0;
  for (const e of rep.j?.empleados ?? []) {
    soloEstas(e, P_EMP).forEach((k) => extra.add('empleado.' + k));
    const w = repWeb.j.empleados.find((q) => q.empleadoId === e.empleadoId);
    for (const d of e.dias) {
      dias++;
      soloEstas(d, P_DIA).forEach((k) => extra.add('dia.' + k));
      const dw = w?.dias.find((q) => q.fecha === d.fecha);
      for (const k of P_DIA) {
        if (k === 'asignaciones' || k === 'delCelular') continue;
        if (JSON.stringify(d[k]) !== JSON.stringify(dw?.[k])) distinto++;
      }
      if (JSON.stringify(d.asignaciones.map((a) => [a.rol, a.esperado, a.marca])) !== JSON.stringify((dw?.asignaciones ?? []).map((a) => [a.rol, a.esperado, a.marca]))) distinto++;
    }
  }
  ver('reportes: mismas personas que la web', rep.estado === 200 && rep.j.empleados.length === repWeb.j.empleados.length && rep.j.empleados.length > 0, `${rep.j?.empleados?.length} personas, ${dias} dias`);
  ver('reportes: solo los campos acordados', extra.size === 0, [...extra].join(' '));
  ver('reportes: los valores son los de la web', distinto === 0, `${distinto} distintos`);
  const conErp = rep.j.empleados.filter((e) => /^HR-EMP-/.test(e.erpEmpleado ?? '')).length;
  ver('reportes: trae el codigo del ERP de cada persona vinculada', conErp > 0, `${conErp} de ${rep.j.empleados.length}`);
  ver('reportes: no trae foto, observaciones ni resumen', !/fotoUrl|observaciones|"resumen"|sucursalColor/.test(JSON.stringify(rep.j)));
  const uno = rep.j.empleados[0].empleadoId;
  const repUno = await con(`/integracion/reportes?desde=${D}&hasta=${H}&empleadoId=${uno}`);
  ver('reportes de una persona', repUno.estado === 200 && repUno.j.empleados.length === 1 && repUno.j.empleados[0].empleadoId === uno);
  ver('reportes: rango invalido 400', (await con(`/integracion/reportes?desde=${H}&hasta=${D}`)).estado === 400 && (await con('/integracion/reportes')).estado === 400);
  ver('reportes: mas de 93 dias 400', (await con(`/integracion/reportes?desde=${dia(-120)}&hasta=${H}`)).estado === 400);
  ver('reportes: empleadoId raro 400', (await con(`/integracion/reportes?desde=${D}&hasta=${H}&empleadoId=1%20or%201=1`)).estado === 400);

  // Lo que la app tiene hoy como propio, para que el ERP arranque igual (ADR-119).
  const act = await con('/integracion/permisos/actual');
  const delCatalogo = new Set(((await con('/integracion/permisos/catalogo')).j?.permisos ?? []).map((p) => p.clave));
  const mapasAct = [...Object.values(act.j?.roles ?? {}), ...Object.values(act.j?.employees ?? {})];
  ver('permisos de hoy en la app: roles, personas por codigo del ERP y quienes no tienen vinculo', act.estado === 200 && soloEstas(act.j, ['roles', 'employees', 'sinVinculo']).length === 0 && Array.isArray(act.j.sinVinculo) && Object.keys(act.j.roles).every((r) => ['trabajador', 'jefe_area', 'rrhh', 'admin'].includes(r)), `${Object.keys(act.j?.roles ?? {}).length} roles con cambios, ${Object.keys(act.j?.employees ?? {}).length} personas, ${act.j?.sinVinculo?.length} sin vinculo`);
  ver('permisos de hoy en la app: solo claves del catalogo y valores si/no', mapasAct.every((m) => Object.entries(m).every(([c, v]) => delCatalogo.has(c) && typeof v === 'boolean')));

  const emp = await con('/integracion/empleados');
  const empIn = await con('/integracion/empleados?inactivos=1');
  const empWeb = await admin('GET', '/empleados');
  ver('empleados: solo id, pin, nombre, activo, correo corporativo, erpEmpleado y el alias del biometrico', emp.estado === 200 && emp.j.length === empWeb.j.length && emp.j.every((e) => soloEstas(e, ['id', 'pin', 'nombre', 'activo', 'emailCorporativo', 'erpEmpleado', 'dispositivoHabitual']).length === 0 && soloEstas(e.dispositivoHabitual, ['alias']).length === 0), `${emp.j?.length} activos, ${empIn.j?.length} con inactivos`);
  ver('empleados con inactivos', empIn.estado === 200 && empIn.j.length >= emp.j.length && emp.j.every((e) => e.activo));

  const per = await con(`/integracion/permisos/historial?eje=solicitud&desde=${P_DESDE}&hasta=${P_HASTA}`);
  const perWeb = await admin('GET', `/permisos/historial?eje=solicitud&desde=${P_DESDE}&hasta=${P_HASTA}`);
  const P_PER = ['id', 'empleadoId', 'erpEmpleado', 'tipo', 'estado', 'creado', 'fechaDesde', 'fechaHasta', 'medioDia', 'minutos', 'horaDesde', 'horaHasta', 'motivo', 'rechazoMotivo', 'etapaRechazo', 'rechazadoEn', 'canceladoEn', 'vistoBuenoEn', 'aprobadoJefeEn', 'confirmadoEn', 'aprobadoRrhhEn', 'mensajes', 'documento', 'solicitadoPor', 'vistoBuenoPor', 'aprobadoJefePor', 'confirmadoPor', 'aprobadoRrhhPor', 'empleado'];
  ver('permisos: mismas solicitudes que la web y solo los campos acordados', per.estado === 200 && per.j.length === perWeb.j.length && per.j.every((p) => soloEstas(p, P_PER).length === 0 && soloEstas(p.empleado, ['id', 'pin', 'emailCorporativo', 'nombre', 'sucursal']).length === 0 && typeof p.empleado.pin === 'string' && 'emailCorporativo' in p.empleado && soloEstas(p.solicitadoPor, ['nombreCompleto']).length === 0), `${per.j?.length} solicitudes`);
  ver('permisos: sin correos de quien aprueba ni ids internos', !/"email"|"emailPersonal"|aprobadorUsuarioIds|fotoUrl|hojaFirmada/.test(JSON.stringify(per.j)));
  ver('permisos: filtro invalido 400', (await con('/integracion/permisos/historial?estado=todos')).estado === 400);

  const ade = await con('/integracion/adelantos');
  const adeWeb = await admin('GET', '/adelantos');
  ver('adelantos: mismos que la web y solo los campos acordados', ade.estado === 200 && ade.j.length === adeWeb.j.length && ade.j.every((a) => soloEstas(a, ['id', 'erpEmpleado', 'cuotas', 'cuota', 'monto', 'debe', 'estado', 'estadoTexto', 'creado', 'motivo', 'rechazoMotivo', 'resueltoPor', 'resueltoEn', 'carta', 'empleado']).length === 0 && soloEstas(a.empleado, ['id', 'pin', 'emailCorporativo', 'nombre', 'sucursal']).length === 0 && typeof a.empleado.pin === 'string' && 'emailCorporativo' in a.empleado && soloEstas(a.carta, ['subidaEn']).length === 0), `${ade.j?.length} pedidos`);
  ver('adelantos: sin tope ni disponible (salen del sueldo)', !/"tope"|"disponible"|"erp"/.test(JSON.stringify(ade.j)));

  const vac = await con('/integracion/vacaciones');
  const vacWeb = await admin('GET', '/vacaciones');
  ver('vacaciones: mismas filas y saldos que la web', vac.estado === 200 && vac.j.filas.length === vacWeb.j.filas.length && vac.j.filas.every((f) => { const w = vacWeb.j.filas.find((q) => q.empleadoId === f.empleadoId); return w && w.saldo === f.saldo && w.ganados === f.ganados && soloEstas(f, ['empleadoId', 'erpEmpleado', 'pin', 'nombre', 'sucursal', 'saldo', 'ganados', 'tomados', 'tomadosPrevios', 'proporcionalEnCurso', 'gestionesSinTomar']).length === 0; }), `${vac.j?.filas?.length} filas`);
  ver('vacaciones: sin fecha de ingreso ni foto', !/fechaIngreso|fotoUrl|antiguedad/.test(JSON.stringify(vac.j)));
  const eVac = vac.j.filas[0].empleadoId;
  const q = `tipo=vacacion&desde=${V_DESDE}&hasta=${V_HASTA}&empleadoId=${eVac}`;
  const pre = await con('/integracion/vacaciones/previa?' + q);
  const preWeb = await admin('GET', '/vacaciones/previa?' + q);
  ver('previa de vacacion: igual que la web', pre.estado === 200 && pre.j.dias === preWeb.j.dias && pre.j.saldoDespues === preWeb.j.saldoDespues && soloEstas(pre.j, ['aplica', 'saldoDespues', 'dias', 'periodo', 'maxPeriodos']).length === 0, JSON.stringify(pre.j));
  ver('previa sin persona 400', (await con(`/integracion/vacaciones/previa?desde=${V_DESDE}&hasta=${V_HASTA}`)).estado === 400);

  // Una marca del celular que exista: de la lista de la web o, si no lista ninguna, probando los primeros ids.
  const mf = await admin('GET', '/marcas-fuera?estado=todas');
  const candidatos = [...(Array.isArray(mf.j) ? mf.j.map((x) => x.id) : []), ...Array.from({ length: 15 }, (_, i) => i + 1)];
  let mWeb = null;
  for (const id of candidatos) { const r = await admin('GET', `/marcas-fuera/${id}`); if (r.estado === 200) { mWeb = r.j; break; } }
  if (mWeb) {
    const m = await con(`/integracion/marcas-fuera/${mWeb.id}`);
    ver('marca del celular: igual que la web y solo los campos acordados', m.estado === 200 && m.j.id === mWeb.id && m.j.hora === mWeb.hora && m.j.latitud === mWeb.latitud && m.j.estado === mWeb.estado && soloEstas(m.j, ['id', 'fecha', 'hora', 'latitud', 'longitud', 'precisionM', 'mapa', 'comentario', 'estado', 'revisadoPor', 'celular', 'simulada', 'foto', 'fotoBorrada', 'alertas', 'empleado']).length === 0 && soloEstas(m.j.empleado, ['id', 'nombre']).length === 0, clavesDe(m.j));
    if (mWeb.foto) {
      ver('marca del celular: la foto apunta a /integracion', m.j.foto === `/integracion/marcas-fuera/${mWeb.id}/foto`, String(m.j.foto));
      const f = await con(`/integracion/marcas-fuera/${mWeb.id}/foto`);
      const fw = await pedir('GET', `/marcas-fuera/${mWeb.id}/foto`, { conCookie: true });
      ver('foto de la marca: los mismos bytes que la web', f.estado === 200 && /^image\//.test(f.r.headers.get('content-type') ?? '') && f.buf.length > 0 && f.buf.equals(fw.buf), `${f.buf.length} bytes`);
    } else console.log('--  la marca no tiene foto: no se prueba la foto');
  } else console.log('--  sin marcas del celular en esta base: no se prueban');
  ver('marca que no existe 404', (await con('/integracion/marcas-fuera/999999999')).estado === 404);

  const hor = await con('/integracion/horarios/semanales');
  const horWeb = await admin('GET', '/horarios/semanales');
  ver('horarios semanales', hor.estado === 200 && hor.j.length === horWeb.j.length && hor.j.every((h, i) => h.nombre === horWeb.j[i].nombre && soloEstas(h, ['nombre', 'esDefault', 'dias']).length === 0), `${hor.j?.length}`);
  const fer = await con('/integracion/config/feriados');
  const ferWeb = await admin('GET', '/config/feriados');
  // Los que la app aplica (2026-11-18): con los ajustes del ERP, solo los del ERP; `origen` dice de donde.
  ver('feriados: los que aplica la app, una sola lista', fer.estado === 200 && fer.j.length === ferWeb.j.length && fer.j.every((f, i) => f.fecha === ferWeb.j[i].fecha && f.nombre === ferWeb.j[i].nombre && String(f.recargo) === String(ferWeb.j[i].recargo) && f.origen === ferWeb.j[i].origen && ['erp', 'app'].includes(f.origen) && soloEstas(f, ['fecha', 'nombre', 'recargo', 'origen']).length === 0) && new Set(fer.j.map((f) => f.fecha)).size === fer.j.length, `${fer.j?.length} (${[...new Set(fer.j?.map((f) => f.origen))].join(', ')})`);
  const reg = await con('/integracion/config/reglas');
  const tolWeb = await admin('GET', '/config/tolerancias').catch(() => null);
  ver(
    'reglas propias: tolerancia, descuentos y solicitudes con los nombres del ERP',
    reg.estado === 200 &&
      typeof reg.j.governed_by_erp === 'boolean' &&
      ['entry_minutes', 'lunch_minutes', 'entry_window', 'lunch_window', 'exit_window'].every((k) => typeof reg.j.tolerance?.[k] === 'number') &&
      Array.isArray(reg.j.tolerance_all) &&
      reg.j.rules?.absence_after === 30 &&
      reg.j.rules.late_scale.length === 6 &&
      reg.j.rules.late_scale[0].min_from === 0 &&
      reg.j.rules.late_scale[5].min_to === null &&
      reg.j.rules.late_scale.every((t, i, a) => i === 0 || t.min_from === a[i - 1].min_to + 1) &&
      ['vacation', 'advance_and_loan', 'overtime'].every((k) => reg.j.request_rules?.[k] && typeof reg.j.request_rules[k] === 'object') &&
      typeof reg.j.request_rules.vacation.diasAnticipacion === 'number' &&
      Array.isArray(reg.j.request_rules.advance_and_loan.bloqueados),
    JSON.stringify(reg.j?.tolerance),
  );
  void tolWeb;

  // ---------- Uso, vencimiento por pantalla y limite ----------
  await new Promise((r) => setTimeout(r, 500));
  const l2 = (await admin('GET', '/integraciones/llaves')).j.llaves.find((l) => l.id === L.id);
  ver('la pantalla muestra el ultimo uso', !!l2.ultimoUso && l2.usos >= 1, `usos anotados ${l2.usos}`);

  // Una segunda llave, para el limite: no deja a la primera sin pedidos.
  const c2 = await admin('POST', '/integraciones/llaves', { nombre: 'PRUEBA-LLAVE limite', alcances: ['asistencia'], dias: 90 });
  const L2 = { id: c2.j.llave.id, clave: c2.j.llave.clave, secreto: c2.j.secreto };
  ver('llave con vigencia', c2.estado === 201 && !!c2.j.llave.expira);
  const tope = lista.j.pedidosPorMinuto;
  const rafaga = await Promise.all(Array.from({ length: tope + 15 }, () => con('/integracion/estado', tok(L2.clave, L2.secreto))));
  const n200 = rafaga.filter((r) => r.estado === 200).length, n429 = rafaga.filter((r) => r.estado === 429);
  ver(`limite: ${tope} pasan y el resto recibe 429 con Retry-After`, n200 === tope && n429.length === 15 && n429.every((r) => Number(r.r.headers.get('retry-after')) >= 1), `200=${n200} 429=${n429.length} Retry-After=${n429[0]?.r.headers.get('retry-after')}`);
  ver('el limite de una llave no frena a la otra', (await con('/integracion/estado')).estado === 200);

  // ---------- Revocar ----------
  const rv = await admin('POST', `/integraciones/llaves/${L.id}/revocar`, {});
  ver('revocar', rv.estado === 200 && rv.j.estado === 'revocada');
  ver('revocada: 401 en el acto', (await con('/integracion/estado')).estado === 401 && (await con(`/integracion/reportes?desde=${D}&hasta=${H}`)).estado === 401);
  ver('a una revocada no se le cambian los alcances', (await admin('PUT', `/integraciones/llaves/${L.id}/alcances`, { alcances: ['asistencia'] })).estado === 400);
  await admin('POST', `/integraciones/llaves/${L2.id}/revocar`, {});
  ver('llave de otro id que no existe 404', (await admin('POST', '/integraciones/llaves/999999999/revocar', {})).estado === 404);

  // Sin permiso de integraciones no se ven ni se crean llaves.
  const sinSesion = await pedir('GET', '/integraciones/llaves');
  ver('sin sesion no se listan las llaves', sinSesion.estado === 401);

  console.log(mal ? `\nFALLARON ${mal} de ${mal + bien}` : `\nlas ${bien} comprobaciones pasaron (${ORIGEN})`);
  process.exit(mal ? 1 : 0);
})().catch((e) => { console.log('FALLO', e.stack || e.message); process.exit(1); });
