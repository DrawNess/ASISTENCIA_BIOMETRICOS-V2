#!/usr/bin/env python3
"""
Genera docs/diagramas/integracion-erp.html: los diagramas de como funciona la
app de asistencia con el ERP (ADR-047 a ADR-065). El PDF sale de imprimir ese
HTML con Chromium:

    python3 docs/diagramas/generar_integracion.py
    chromium --headless --no-pdf-header-footer --virtual-time-budget=3000 \
      --print-to-pdf=docs/diagramas/integracion-erp.pdf docs/diagramas/integracion-erp.html

Solo usa la libreria estandar. En los diagramas de carriles (swimlanes) cada
paso dice en que carril y en que columna va; las flechas las traza el script
de la pagina con la posicion real de cada caja.
"""
from html import escape
from pathlib import Path

AQUI = Path(__file__).resolve().parent
ESTADO = 'Estado al 07/10/2026 · master 5112dcd · ADR-047 a ADR-065'
TOTAL = 7

# ---------------------------------------------------------------- colores
C = {
    'app': '#0b4db5', 'app_s': '#e8f0ff',
    'erp': '#1f7a43', 'erp_s': '#e7f6ec',
    'mano': '#a35a00', 'mano_s': '#fff3e3',
    'aviso': '#b3261e', 'aviso_s': '#fdecec',
    'gris': '#5b6478', 'gris_s': '#f3f5f9',
    'linea': '#c9d0dc', 'texto': '#1d2433',
}
TIPO = {  # borde y fondo de cada clase de paso
    'mano': (C['mano'], C['mano_s'], 'A MANO'),
    'app': (C['app'], C['app_s'], 'AUTOMÁTICO'),
    'erp': (C['erp'], C['erp_s'], 'EN EL ERP'),
    'erp_mano': (C['erp'], '#ffffff', 'A MANO EN EL ERP'),
}


def x(t: str) -> str:
    return escape(t, quote=True)


# ---------------------------------------------------------------- carriles
def carriles(nombre, lanes, pasos, flechas, columnas):
    """
    Diagrama de carriles en una grilla CSS: el texto se acomoda solo y las
    flechas las traza el script del final con la posicion real de cada caja.
    lanes: [(nombre, sub, fondo)]
    pasos: {id: (carril, columna, tipo, cuando, titulo, texto corto)}, numerados en orden
    flechas: [(desde, hasta, punteada)]: a la columna siguiente, o en la misma
    columna hacia abajo.
    """
    out = [f'<div class="carril-grid" style="grid-template-columns: 25mm repeat({columnas}, minmax(0, 1fr))">']
    for i, (titulo, sub, fondo) in enumerate(lanes):
        out.append(f'<div class="lane-bg" style="grid-row:{i + 1};background:{fondo}"></div>')
        out.append(f'<div class="lane-lbl" style="grid-row:{i + 1}"><b>{x(titulo)}</b><small>{x(sub)}</small></div>')
    for n, (pid, (lane, col, tipo, cuando, titulo, texto)) in enumerate(pasos.items(), start=1):
        borde, fondo, etiqueta = TIPO[tipo]
        tag = etiqueta + (f' · {cuando}' if cuando else '')
        out.append(
            f'<div class="paso" id="{nombre}-{pid}" style="grid-row:{lane + 1};grid-column:{col + 2};border-color:{borde};background:{fondo}">'
            f'<span class="tag" style="color:{borde}">{x(tag)}</span>'
            f'<span class="t"><i style="background:{borde}">{n}</i><b>{x(titulo)}</b></span><span class="tx">{x(texto)}</span></div>'
        )
    datos = ','.join(f'["{nombre}-{a}","{nombre}-{b}",{1 if p else 0}]' for a, b, p in flechas)
    out.append(f"<svg class=\"flechas\" data-flechas='[{datos}]'></svg></div>")
    return '\n'.join(out)


DIBUJAR = """
<script>
function dibujarFlechas() {
  document.querySelectorAll('.carril-grid').forEach(function (g, n) {
    var svg = g.querySelector('svg.flechas');
    var base = g.getBoundingClientRect();
    svg.setAttribute('width', base.width);
    svg.setAttribute('height', base.height);
    svg.setAttribute('viewBox', '0 0 ' + base.width + ' ' + base.height);
    var id = 'punta' + n;
    var html = '<defs><marker id="' + id + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#5b6478"/></marker></defs>';
    var caja = function (el) {
      var r = el.getBoundingClientRect();
      return { l: r.left - base.left, r: r.right - base.left, t: r.top - base.top, b: r.bottom - base.top,
               cx: (r.left + r.right) / 2 - base.left, cy: (r.top + r.bottom) / 2 - base.top };
    };
    JSON.parse(svg.dataset.flechas).forEach(function (f) {
      var p = caja(document.getElementById(f[0])), q = caja(document.getElementById(f[1])), d;
      if (Math.abs(p.cx - q.cx) < 6) d = 'M' + p.cx + ',' + p.b + ' L' + q.cx + ',' + (q.t - 1);
      else if (Math.abs(p.cy - q.cy) < 2) d = 'M' + p.r + ',' + p.cy + ' L' + (q.l - 1) + ',' + q.cy;
      else {
        var xm = (p.r + q.l) / 2;
        d = 'M' + p.r + ',' + p.cy + ' L' + xm + ',' + p.cy + ' L' + xm + ',' + q.cy + ' L' + (q.l - 1) + ',' + q.cy;
      }
      html += '<path d="' + d + '" fill="none" stroke="#5b6478" stroke-width="1.3"' + (f[2] ? ' stroke-dasharray="4 3"' : '') + ' marker-end="url(#' + id + ')"/>';
    });
    svg.innerHTML = html;
  });
}
dibujarFlechas();
if (document.fonts) document.fonts.ready.then(dibujarFlechas);
</script>"""


# ---------------------------------------------------------------- piezas
def pagina(n, titulo, bajada, cuerpo):
    return f'''
<section class="pagina">
  <header class="cab"><span class="marca"><b>Gemmatex</b> · Asistencia ↔ ERPNext</span><span class="num">{n} / {TOTAL}</span></header>
  <h1>{x(titulo)}</h1>
  <p class="bajada">{bajada}</p>
  {cuerpo}
  <footer class="pie"><span>{x(ESTADO)}</span><span>Integraciones de la app: Configuración → Integraciones</span></footer>
</section>'''


def chip(tipo, texto=None):
    borde, fondo, etiqueta = TIPO[tipo]
    return f'<span class="chip" style="color:{borde};background:{fondo};border-color:{borde}">{x(texto or etiqueta)}</span>'


# ---------------------------------------------------------------- 1. portada
p1 = pagina(1, 'Cómo funciona la app de asistencia con el ERP',
            'Quién hace qué, qué viaja entre las dos y cuándo. Para revisar de punta a punta: cada página es un tramo.', f'''
<div class="portada">
  <div class="bloque">
    <h2>En este documento</h2>
    <ol class="indice">
      <li><b>Mapa general</b>: todo lo que viaja entre la app y el ERP, en qué dirección y cada cuánto.</li>
      <li><b>Permisos y vacaciones</b>: de la solicitud a la licencia en el ERP.</li>
      <li><b>Anticipos y préstamos</b>: de la solicitud al pago de Finanzas y al descuento en la boleta.</li>
      <li><b>El ciclo de cada mes</b>: descuentos del artículo 45, cuotas y la Planilla del mes.</li>
      <li><b>Lo que corre solo</b>: los relojes de la app, los controles y quién ve qué.</li>
      <li><b>Lo que falta</b>: antes de usarlo en producción, y decisiones pendientes.</li>
    </ol>
  </div>
  <div class="bloque">
    <h2>Cómo leer los diagramas</h2>
    <table class="leyenda">
      <tr><td>{chip("mano")}</td><td>Lo hace una persona en la app (la persona, el jefe o RR.HH.).</td></tr>
      <tr><td>{chip("app")}</td><td>Lo hace la app sola, sin que nadie toque nada.</td></tr>
      <tr><td>{chip("erp")}</td><td>Queda en el ERP; lo crea o lo lee la app.</td></tr>
      <tr><td>{chip("erp_mano")}</td><td>Lo hace una persona en el ERP (Finanzas, RR.HH. o contabilidad).</td></tr>
      <tr><td><span class="flecha-ej">→</span></td><td>El orden de los pasos. El texto sobre la flecha dice cuándo pasa.</td></tr>
    </table>
    <h2 class="mt">Las dos partes</h2>
    <div class="dos">
      <div class="lado app"><b>App de asistencia</b><span>Manda en la asistencia: marcas, horarios, organigrama, permisos, vacaciones (el saldo lo calcula con la ley boliviana), solicitudes y descuentos del mes.</span></div>
      <div class="lado erp"><b>ERPNext (Frappe HR)</b><span>Manda en los datos de la persona (nombre, cargo, ingreso, baja), el sueldo, la contabilidad, los pagos y la planilla. Lo sensible vive solo ahí.</span></div>
    </div>
    <p class="nota">Todo lo que la app escribe en el ERP lo hace con un solo usuario, el de integración: en el ERP se puede filtrar por él para ver exactamente qué hizo la app.</p>
  </div>
</div>''')

# ---------------------------------------------------------------- 2. mapa general
FLUJOS = [
    # (app, direccion, que viaja, cuando, erp, seccion)
    ('Ficha de la persona', '←', 'Nombre, cargo, fecha de ingreso, baja', 'Con "Traer" o cada 15 min (si "automático")', 'Employee', '1 · 2'),
    ('Sueldo y aportes · Historial de pagos', '←', 'Sueldo, aportes y boletas: se leen al momento, no se guardan', 'Al abrir la pantalla (solo la persona y el admin)', 'Employee · Salary Slip', '—'),
    ('Contacto', '→', 'Teléfono, correo, dirección (lo que se edita en la app)', 'Al guardar, por la cola (cada 30 s)', 'Employee', '6'),
    ('Marcas del biométrico', '→', 'Cada marca, como registro (el ERP no calcula)', 'Cada 30 s', 'Employee Checkin', '3'),
    ('Días calculados', '→', 'Presente o ausente, entrada, salida, horas, retraso', 'Cada 5 min, hasta ayer', 'Attendance', '4'),
    ('Permisos y vacaciones', '→', 'Licencia aprobada, con el tipo final que eligió RR.HH.', 'Cada 5 min', 'Leave Application', '5'),
    ('Saldo de vacaciones', '→', 'Una asignación de "Vacación" por persona', 'Cada 10 min', 'Leave Allocation', '5'),
    ('Anticipos y préstamos', '⇄', 'La app crea el adelanto; después lee si se pagó y cuánto se devolvió', 'Al aprobar · lectura cada día 8:00 y al abrir', 'Employee Advance', '5'),
    ('Descuentos del mes', '→', 'Atrasos, inasistencias, adelantos y cuotas de préstamo', 'Botón "Mandar" de RR.HH.', 'Additional Salary', '—'),
    ('Estado de cuenta', '←', 'Qué cuota entró en qué boleta confirmada', 'Cada día 8:00 y al abrir', 'Salary Slip', '—'),
    ('Control', '←', 'Compara la app con lo que hay de verdad en el ERP', 'Cada noche desde las 3:00', 'Todo lo anterior', '7'),
]
filas = []
for app, dirn, que, cuando, erp, sec in FLUJOS:
    clase = {'→': 'ida', '←': 'vuelta', '⇄': 'ambas'}[dirn]
    filas.append(f'''
    <div class="m-app">{x(app)}</div>
    <div class="m-flecha {clase}"><span class="m-que">{x(que)}</span><span class="m-dir">{dirn}</span><span class="m-cuando">{x(cuando)}</span></div>
    <div class="m-erp">{x(erp)}</div>
    <div class="m-sec">{x(sec)}</div>''')
p2 = pagina(2, 'Mapa general: qué viaja entre la app y el ERP',
            'Cada fila es un tipo de dato. La flecha dice hacia dónde va; abajo, cada cuánto. La última columna es la sección de Configuración → Integraciones donde se prende.', f'''
<div class="mapa">
  <div class="m-cab app">App de asistencia</div><div class="m-cab mid">Qué viaja · cuándo</div><div class="m-cab erp">ERPNext (documento)</div><div class="m-cab sec">Sección</div>
  {''.join(filas)}
</div>
<p class="nota"><b>→</b> de la app al ERP · <b>←</b> del ERP a la app · <b>⇄</b> las dos. Sin la integración prendida (o sin la casilla de esa parte), la app no manda nada: lo que pasa queda solo en la app.</p>''')

# ---------------------------------------------------------------- 3. permisos y vacaciones
def detalles(items, extra=''):
    """El detalle de cada paso, numerado como en el diagrama."""
    lis = ''.join(f'<li><b>{x(t)}.</b> {d}</li>' for t, d in items)
    return f'<div class="detalles"><ol>{lis}</ol>{extra}</div>'


L1 = [('Persona', 'quien pide', '#ffffff'), ('Jefe', 'de su cadena', C['gris_s']),
      ('RR.HH.', 'aprueba al final', '#ffffff'), ('App', 'sola', C['app_s']), ('ERP', 'lo crea la app', C['erp_s'])]
P1 = {
    'a': (0, 0, 'mano', '', 'Pide', 'Permiso o vacaciones'),
    'b': (3, 1, 'app', '', 'Revisa y avisa', 'Anticipación y saldo'),
    'c': (1, 2, 'mano', '', 'Etapa 1', 'Aprueba o rechaza'),
    'd': (2, 3, 'mano', '', 'Aprobación final', 'Elige el tipo del permiso'),
    'e': (3, 4, 'app', '', 'Queda aprobado', 'Avisa a la persona'),
    'f': (4, 4, 'erp', 'CADA 5 MIN', 'Licencia aprobada', 'Leave Application'),
    'g': (4, 5, 'erp', 'CADA 10 MIN', 'Saldo de vacaciones', 'Leave Allocation'),
}
F1 = [('a', 'b', 0), ('b', 'c', 0), ('c', 'd', 0), ('d', 'e', 0), ('e', 'f', 0), ('f', 'g', 1)]
D1 = [
    ('Pide', 'Solicitudes → Nueva solicitud. <b>Permiso</b>, con una pista (salud, trámite, familiar o personal) que solo orienta a RR.HH.; o <b>Vacaciones</b>.'),
    ('Revisa y avisa', 'Vacaciones: al menos <b>3 días hábiles</b> de anticipación (los días de antes salen bloqueados en el calendario) y saldo que alcance, contando lo pedido sin aprobar. Avisa al jefe en la campana.'),
    ('Etapa 1', 'El jefe de su cadena de mando aprueba o rechaza con motivo. No elige el tipo. Si no hay nadie arriba con usuario, no hay etapa 1: va directo a RR.HH.'),
    ('Aprobación final', 'RR.HH. aprueba o rechaza. En un permiso <b>elige el tipo</b>: con goce, sin goce, licencia médica, a cuenta de vacación u otro; sin elegir no se aprueba. La vacación ya viene con su tipo.'),
    ('Queda aprobado', 'Avisa a la persona. Esos días no cuentan como falta y aparecen en la agenda.'),
    ('Licencia aprobada', 'Leave Application con el tipo final: Vacación, Permiso con goce, Permiso sin goce, Licencia médica u Otro permiso ("a cuenta de vacación" va como Vacación). Antes, la app anula los días (Attendance) que había mandado en esas fechas.'),
    ('Saldo de vacaciones', 'Una Leave Allocation de "Vacación" por persona, con lo ganado más los ajustes. La licencia de vacación la consume. El saldo lo calcula la app con la ley; el ERP lo refleja.'),
]
p3 = pagina(3, 'Permisos y vacaciones', 'La persona pide; el jefe y RR.HH. aprueban; la app manda la licencia al ERP. El tipo del permiso lo decide RR.HH. al aprobar (ADR-063).',
            carriles('p3', L1, P1, F1, 6) + detalles(D1, '''
<div class="aparte">
  <p><b>RR.HH. registra por otra persona</b>: queda aprobado de una vez, con su tipo y su documento, sin anticipación.</p>
  <p><b>Corregir o anular</b> uno aprobado anula su licencia en el ERP y manda la nueva. <b>Rechazar</b> pide un motivo, en cualquier etapa.</p>
  <p><b>Para que viaje</b>: integración prendida, persona emparejada (sección 1) y la casilla "Permisos y vacaciones" (sección 5).</p>
</div>'''))

# ---------------------------------------------------------------- 4. anticipos y prestamos
L2 = [('Persona', 'quien pide', '#ffffff'), ('RR.HH.', 'aprueba, manda', C['gris_s']), ('App', 'sola', C['app_s']),
      ('ERP', 'lo crea la app', C['erp_s']), ('Finanzas', 'en el ERP', '#ffffff'), ('Planilla', 'en el ERP', C['gris_s'])]
P2 = {
    'a': (0, 0, 'mano', '', 'Pide', 'Anticipo o préstamo'),
    'b': (1, 1, 'mano', '', 'Aprueba', 'Dentro del límite'),
    'c': (3, 1, 'erp', 'AL APROBAR', 'Adelanto', 'Employee Advance'),
    'd': (4, 2, 'erp_mano', '', 'Paga', 'Crear → Pago'),
    'e': (2, 3, 'app', '8:00 / AL ABRIR', 'Lo ve pagado', 'Estado de cuenta'),
    'f': (1, 4, 'mano', 'CADA MES', 'Manda la cuota', 'Descuentos del mes'),
    'g': (3, 4, 'erp', '', 'Salario adicional', 'Additional Salary'),
    'h': (5, 5, 'erp_mano', '', 'Confirma', 'Planilla del mes'),
    'i': (2, 6, 'app', '8:00 / AL ABRIR', 'Descontado', 'Estado de cuenta'),
}
F2 = [('a', 'b', 0), ('b', 'c', 0), ('c', 'd', 0), ('d', 'e', 0), ('e', 'f', 0), ('f', 'g', 0), ('g', 'h', 0), ('h', 'i', 0)]
D2 = [
    ('Pide', '<b>Anticipo</b> (se descuenta en una vez) o <b>préstamo</b> (2 a 12 cuotas). Hasta su tope: el menor entre 3 sueldos y el finiquito estimado, menos lo que debe y lo pedido sin aprobar. Desde los 90 días de trabajo, si lo tiene habilitado (Configuración → Permisos).'),
    ('Aprueba', 'RR.HH. ve si entra en el límite y lo que ya debe; el tope en Bs solo lo ve el admin. El jefe no participa ni lo ve.'),
    ('Adelanto', 'La app crea el Employee Advance confirmado y sin pagar, con el motivo, el plan de cuotas y quién aprobó. <b>Solo si al aprobar está prendida</b> la casilla "Anticipos y préstamos" (sección 5): lo aprobado con la casilla apagada no se manda después.'),
    ('Paga', 'Finanzas, en el adelanto: Crear → Pago → Validar. Asiento: debe 1610 Avances de empleado, haber caja o banco.'),
    ('Lo ve pagado', 'La app lee el adelanto cada día desde las 8:00, o al abrirlo: el estado de cuenta dice "Pago", con la fecha del ERP.'),
    ('Manda la cuota', 'RR.HH., desde Descuentos del mes, con los borradores de la planilla armados. Un préstamo, una cuota por mes hasta completar.'),
    ('Salario adicional', '"Adelanto de sueldo" o "Cuota de préstamo", con fecha del último día del mes.'),
    ('Confirma', 'Al confirmar la Planilla del mes, la boleta descuenta la cuota.'),
    ('Descontado', 'La app lee la boleta confirmada y anota la cuota en el estado de cuenta. Con todo descontado, el adelanto queda "Descontado".'),
]
p4 = pagina(4, 'Anticipos y préstamos', 'RR.HH. aprueba, Finanzas paga en el ERP y cada mes se descuenta en la boleta; todo queda en el estado de cuenta (ADR-059, 062 y 064).',
            carriles('p4', L2, P2, F2, 7) + detalles(D2, '''
<div class="aparte">
  <p><b>Devolución en caja</b>: Finanzas la registra en el adelanto. La app la anota en el estado de cuenta y descuenta menos: el préstamo termina antes.</p>
  <p class="alerta"><b>Ojo</b>: la Planilla del mes confirma sin Entrada de Nómina, así que no hace asiento: en el ERP el adelanto sigue "Pagado" aunque la boleta lo descuente.</p>
</div>'''))

# ---------------------------------------------------------------- 5. ciclo del mes
ETAPAS = [
    ('app', 'Todo el mes', 'La app calcula', 'Artículo 45 con las marcas: atrasos e inasistencias. Las cuotas de los anticipos y préstamos pagados.', 'Descuentos del mes'),
    ('mano', 'Antes de cerrar', 'RR.HH. revisa y ajusta', 'Una ausencia en el puesto, una justificación (con motivo). Los días "para revisar".', 'Descuentos del mes → Ajustar'),
    ('erp_mano', 'Fin de mes', 'Se arman los borradores', 'Crean la asignación salarial de cada persona: sin ella el ERP no acepta descuentos. En días pagados, RR.HH. resta los sin goce.', 'ERP → Planilla del mes'),
    ('mano', 'Con los borradores', 'RR.HH. manda', 'Un Salario Adicional por persona y concepto, con fecha del último día del mes. Mandar dos veces no duplica.', 'Descuentos → "Mandar a la planilla del ERP"'),
    ('erp_mano', 'Al cerrar', 'Se confirma la planilla', 'Cada boleta se recalcula y suma lo mandado. A una boleta confirmada ya no entra nada.', 'ERP → Planilla del mes'),
    ('app', 'Después', 'La app lee las boletas', 'Las cuotas descontadas pasan al estado de cuenta; la persona ve su boleta en su historial de pagos.', 'Sola: cada día desde las 8:00, o al abrir'),
]
etapas = ''.join(f'''
  <div class="etapa" style="border-color:{TIPO[t][0]};background:{TIPO[t][1]}">
    <div class="e-cuando">{x(cuando)}</div>
    {chip(t)}
    <div class="e-t">{x(titulo)}</div>
    <div class="e-x">{x(texto)}</div>
    <div class="e-donde">{x(donde)}</div>
  </div>''' for t, cuando, titulo, texto, donde in ETAPAS)
p5 = pagina(5, 'El ciclo de cada mes: descuentos y planilla', 'La app calcula y prepara; mandar y confirmar lo hacen personas. El descuento en sí lo hace la planilla del ERP (ADR-061, ADR-064).', f'''
<div class="ciclo">{etapas}</div>
<div class="tres">
  <div class="caja aviso"><h3>Avisos (campana de RR.HH., cada día desde las 8:00)</h3>
    <p><b>"Descuentos por mandar"</b>: algo pagado sin mandar a la planilla del mes. Sale cuando ya hay borradores, en los últimos 5 días o si el mes ya pasó. Una vez por día.</p>
    <p><b>"Una boleta salió sin descontar"</b>: la boleta se confirmó sin la cuota. Lo no mandado pasa solo al mes siguiente; lo mandado que quedó fuera dice qué anular en el ERP. Una sola vez.</p></div>
  <div class="caja"><h3>Artículo 45 (reglamento interno)</h3>
    <p>Minutos de la primera entrada, después de 5 de tolerancia, sumados en el mes: 31–45 medio día; 46–60 uno; 61–90 dos; 91–120 tres; 121 o más, cuatro.</p>
    <p>Más de 30 min tarde: medio día de inasistencia (1 día). No venir: un día (2 días). Un día sin marcas de nadie en la sucursal va "para revisar". Cada día = sueldo ÷ 30.</p></div>
  <div class="caja"><h3>Conceptos que llegan a la boleta</h3>
    <p>"Descuento por atrasos" · "Descuento por inasistencias" · "Adelanto de sueldo" · "Cuota de préstamo" (Salario Adicional, de tipo deducción).</p>
    <p>Los permisos sin goce no van como descuento: la Planilla del mes paga 30 días y RR.HH. resta los días sin goce (la app le dice cuántos).</p></div>
</div>''')

# ---------------------------------------------------------------- 6. lo que corre solo
RELOJES = [
    ('Marcas al ERP', 'Cada 30 s', 'Manda las marcas nuevas y saca del ERP las que se borraron.', 'Si el ERP la rechaza, queda en error con el motivo. Si no responde, espera (1, 5, 15, 60 min) y vuelve.'),
    ('Cola de envíos', 'Cada 30 s', 'El contacto y los anticipos y préstamos aprobados.', 'Si no responde, reintenta cada vez más espaciado; si lo rechaza, queda en error con "Reintentar".'),
    ('Días al ERP', 'Cada 5 min', 'Los días calculados hasta ayer; si un día cambia, lo anula y lo manda de nuevo.', 'Espera y vuelve; el motivo queda en la sección 4.'),
    ('Licencias al ERP', 'Cada 5 min', 'Permisos y vacaciones aprobados; anula los corregidos o anulados.', 'Muestra el motivo; "Reintentar".'),
    ('Saldos de vacaciones', 'Cada 10 min', 'La asignación de cada persona cuando gana días o hay un ajuste.', 'Queda "para revisar" o en error, con el motivo y "Reintentar".'),
    ('Datos de la persona', 'Cada 15 min', 'Trae del ERP los cambios (si está prendido "automático").', 'Se ve en la sección 2.'),
    ('Control de cobros', 'Cada día, 8:00', 'Lee anticipos y boletas, anota el estado de cuenta y avisa a RR.HH.', 'Si el ERP no responde, queda lo último que se supo.'),
    ('Control de la noche', 'Cada día, 3:00', 'Compara la app con el ERP: marcas, días, licencias, saldos, contacto y adelantos.', 'Solo lee: si algo no coincide, avisa en la campana de los admin.'),
]
filas6 = ''.join(f'<tr><td><b>{x(a)}</b></td><td class="nw">{x(b)}</td><td>{x(c)}</td><td>{x(d)}</td></tr>' for a, b, c, d in RELOJES)
VE = [
    ('Sueldo, aportes, finiquito, historial de pagos', 'La persona (lo suyo) y el admin', 'Nadie más: ni RR.HH.'),
    ('Anticipos y préstamos', 'La persona (los suyos), RR.HH. y el admin', 'RR.HH. ve "Dentro / Pasa el límite", sin el tope. El jefe nunca.'),
    ('Permisos y vacaciones', 'La persona, su cadena de mando y RR.HH.', 'El jefe de otra área no.'),
    ('Descuentos del mes', 'RR.HH. y el admin', 'Los montos en Bs, solo el admin.'),
]
filas6b = ''.join(f'<tr><td><b>{x(a)}</b></td><td>{x(b)}</td><td>{x(c)}</td></tr>' for a, b, c in VE)
p6 = pagina(6, 'Lo que corre solo, y quién ve qué', 'Los relojes de la app (con la integración y la casilla de cada parte prendidas). Lo que no está acá lo hace una persona: aprobar, mandar los descuentos, pagar y confirmar la planilla.', f'''
<div class="dos-col">
  <div><table class="tabla"><thead><tr><th>Proceso</th><th>Cada cuánto</th><th>Qué hace</th><th>Si falla</th></tr></thead><tbody>{filas6}</tbody></table></div>
  <div>
    <table class="tabla"><thead><tr><th>Dato</th><th>Lo ve</th><th>Ojo</th></tr></thead><tbody>{filas6b}</tbody></table>
    <div class="caja mt"><h3>Lo que hace una persona, siempre</h3>
      <p>{chip("mano")} Pedir, aprobar, ajustar y <b>mandar</b> los descuentos del mes.</p>
      <p>{chip("erp_mano")} <b>Pagar</b> los anticipos (Finanzas), <b>armar y confirmar</b> la Planilla del mes, registrar devoluciones en caja.</p></div>
  </div>
</div>''')

# ---------------------------------------------------------------- 7. lo que falta
FALTA = [
    ('Producción', 'RR.HH.', 'Cargar en el ERP el salario básico, el bono y los aportes: hoy están en 0. Sin eso no hay tope de anticipos ni préstamos, finiquito ni montos de descuento.'),
    ('Producción', 'Admin del ERP', 'Darle al usuario de integración el rol "Expense Approver" (crear adelantos).'),
    ('Producción', 'Contabilidad', 'La cuenta de anticipos ("por cobrar") en la compañía, y los conceptos de descuento con sus cuentas: atrasos, inasistencias, adelanto de sueldo, cuota de préstamo.'),
    ('ERP', 'Admin del ERP', 'Darle "Cancelar" a HR Manager en Salario Adicional: sin eso, corregir algo ya mandado no se aplica (la app lo avisa y deja el anterior).'),
    ('ERP', 'Contabilidad', 'Que la Planilla del mes haga el asiento (o registrar la planilla): hoy el anticipo queda "Pagado" en el ERP aunque se descuente.'),
    ('Decisión', 'RR.HH. y contabilidad', 'La base del día de sanción: básico más bono de la ficha (hoy) o el total ganado de la planilla.'),
    ('Decisión', 'RR.HH. y contabilidad', 'Un máximo por mes: el tope permite deber hasta 3 sueldos, así que un anticipo puede pasar lo que trae una boleta.'),
    ('App', 'Desarrollo', 'Lo aprobado con la casilla de anticipos apagada no se manda después; el control de la noche cuenta documentos, no montos; aviso de baja con deuda.'),
    ('Despliegue', 'Desarrollo', '19 cambios en master sin subir a producción, con 6 migraciones nuevas. Se suben y despliegan cuando lo digas.'),
]
filas7 = ''.join(f'<tr><td><span class="et et-{x(a.lower())}">{x(a)}</span></td><td class="nw">{x(b)}</td><td>{x(c)}</td><td class="caja-check"></td></tr>' for a, b, c in FALTA)
p7 = pagina(7, 'Lo que falta', 'Antes de usarlo con plata real en producción. La última columna es para tildar al revisar.', f'''
<table class="tabla falta"><thead><tr><th>Dónde</th><th>Quién</th><th>Qué</th><th>✓</th></tr></thead><tbody>{filas7}</tbody></table>
<p class="nota">Documentos de referencia en el repositorio: 19 (plan de la integración), 22 (bitácora de lo hecho en el ERP), 23 (pasos para producción), 25 (guía de la integración), 26 (anticipos y préstamos), 27 (descuentos del mes), 28 (solicitudes).</p>''')

# ---------------------------------------------------------------- estilos
CSS = f'''
@page {{ size: A4 landscape; margin: 0; }}
* {{ box-sizing: border-box; }}
html, body {{ margin: 0; padding: 0; }}
body {{ font-family: 'Noto Sans', 'Liberation Sans', sans-serif; color: {C['texto']}; font-size: 10.5pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }}
.pagina {{ width: 297mm; height: 210mm; padding: 10mm 13mm 9mm; position: relative; overflow: hidden; page-break-after: always; display: flex; flex-direction: column; }}
.pagina:last-child {{ page-break-after: auto; }}
.cab {{ display: flex; justify-content: space-between; font-size: 8.5pt; color: {C['gris']}; border-bottom: 2px solid {C['app']}; padding-bottom: 2.5mm; margin-bottom: 4mm; }}
.cab .marca b {{ color: {C['app']}; }}
h1 {{ font-size: 19pt; margin: 0 0 1.5mm; color: {C['app']}; letter-spacing: -0.2px; }}
.bajada {{ margin: 0 0 4mm; color: {C['gris']}; font-size: 10pt; max-width: 250mm; }}
h2 {{ font-size: 12pt; margin: 0 0 2.5mm; color: {C['texto']}; }}
h3 {{ font-size: 10pt; margin: 0 0 1.5mm; }}
.mt {{ margin-top: 4mm; }}
.pie {{ margin-top: auto; display: flex; justify-content: space-between; font-size: 7.5pt; color: {C['gris']}; border-top: 1px solid {C['linea']}; padding-top: 2mm; }}
.nota {{ font-size: 8.5pt; color: {C['gris']}; margin: 3mm 0 0; }}
.chip {{ display: inline-block; font-size: 7pt; font-weight: 700; letter-spacing: 0.4px; padding: 0.6mm 2mm; border: 1px solid; border-radius: 10px; white-space: nowrap; }}
/* portada */
.portada {{ display: grid; grid-template-columns: 1fr 1.15fr; gap: 9mm; flex: 1; }}
.bloque {{ background: {C['gris_s']}; border-radius: 4mm; padding: 6mm 7mm; }}
.indice {{ margin: 0; padding-left: 5mm; line-height: 1.75; font-size: 10.5pt; }}
.indice li::marker {{ color: {C['app']}; font-weight: 700; }}
.leyenda td {{ padding: 1.4mm 2mm 1.4mm 0; font-size: 9.5pt; vertical-align: middle; }}
.flecha-ej {{ font-size: 16pt; color: {C['gris']}; }}
.dos {{ display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }}
.lado {{ border-radius: 3mm; padding: 4mm; display: flex; flex-direction: column; gap: 1.5mm; font-size: 9pt; }}
.lado b {{ font-size: 11pt; }}
.lado.app {{ background: {C['app_s']}; border: 1.4px solid {C['app']}; }}
.lado.app b {{ color: {C['app']}; }}
.lado.erp {{ background: {C['erp_s']}; border: 1.4px solid {C['erp']}; }}
.lado.erp b {{ color: {C['erp']}; }}
/* mapa */
.mapa {{ display: grid; grid-template-columns: 48mm 1fr 40mm 14mm; column-gap: 3mm; row-gap: 1.6mm; align-items: stretch; }}
.m-cab {{ font-size: 8pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; padding: 1.5mm 2mm; border-radius: 2mm; }}
.m-cab.app {{ color: {C['app']}; background: {C['app_s']}; }}
.m-cab.erp {{ color: {C['erp']}; background: {C['erp_s']}; }}
.m-cab.mid, .m-cab.sec {{ color: {C['gris']}; background: {C['gris_s']}; text-align: center; }}
.m-app {{ background: {C['app_s']}; border-left: 3px solid {C['app']}; padding: 1.8mm 2.5mm; font-weight: 700; font-size: 9pt; display: flex; align-items: center; border-radius: 0 2mm 2mm 0; }}
.m-erp {{ background: {C['erp_s']}; border-right: 3px solid {C['erp']}; padding: 1.8mm 2.5mm; font-weight: 700; font-size: 8.8pt; display: flex; align-items: center; justify-content: flex-end; text-align: right; border-radius: 2mm 0 0 2mm; color: {C['erp']}; }}
.m-sec {{ display: flex; align-items: center; justify-content: center; font-weight: 700; color: {C['gris']}; font-size: 9pt; }}
.m-flecha {{ display: grid; grid-template-columns: 1fr 9mm 1fr; align-items: center; gap: 2mm; border-bottom: 1.5px dashed {C['linea']}; font-size: 8.4pt; padding: 0.5mm 0; }}
.m-que {{ text-align: right; }}
.m-cuando {{ color: {C['gris']}; font-style: italic; }}
.m-dir {{ text-align: center; font-size: 15pt; font-weight: 700; }}
.ida .m-dir {{ color: {C['app']}; }}
.vuelta .m-dir {{ color: {C['erp']}; }}
.ambas .m-dir {{ color: {C['mano']}; }}
/* carriles */
.carril-grid {{ display: grid; position: relative; grid-auto-rows: minmax(12mm, auto); flex: none; border: 1px solid {C['linea']}; border-radius: 2mm; overflow: hidden; }}
.lane-bg {{ grid-column: 1 / -1; border-top: 1px solid {C['linea']}; z-index: 0; }}
.lane-bg:first-child {{ border-top: 0; }}
.lane-lbl {{ grid-column: 1; z-index: 1; display: flex; flex-direction: column; justify-content: center; padding: 0 2.5mm; border-right: 1px solid {C['linea']}; }}
.lane-lbl b {{ font-size: 9.5pt; }}
.lane-lbl small {{ font-size: 7.4pt; color: {C['gris']}; }}
.paso {{ z-index: 2; align-self: center; margin: 1.3mm 2.4mm; border: 1.3px solid; border-radius: 2mm; padding: 1.1mm 1.8mm 1.3mm; display: flex; flex-direction: column; gap: 0.4mm; }}
.paso .tag {{ font-size: 5.9pt; font-weight: 700; letter-spacing: 0.3px; }}
.paso .t {{ display: flex; align-items: center; gap: 1.4mm; }}
.paso .t i {{ font-style: normal; color: #fff; font-size: 6.6pt; font-weight: 700; width: 3.6mm; height: 3.6mm; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; flex: none; }}
.paso .t b {{ font-size: 8.6pt; line-height: 1.15; }}
.paso .tx {{ font-size: 7.4pt; color: {C['gris']}; }}
.detalles {{ display: grid; grid-template-columns: 2.6fr 1fr; gap: 4mm; margin-top: 3mm; }}
.detalles ol {{ margin: 0; padding-left: 4.5mm; columns: 2; column-gap: 5mm; font-size: 7.8pt; line-height: 1.32; }}
.detalles li {{ break-inside: avoid; margin-bottom: 1.2mm; }}
.detalles li::marker {{ font-weight: 700; color: {C['app']}; }}
.aparte {{ background: {C['gris_s']}; border-radius: 2mm; padding: 2.5mm 3mm; font-size: 7.8pt; line-height: 1.32; }}
.aparte p {{ margin: 0 0 1.6mm; }}
.aparte p:last-child {{ margin: 0; }}
.aparte .alerta {{ background: {C['aviso_s']}; border-left: 3px solid {C['aviso']}; padding: 1.5mm 2mm; border-radius: 1mm; }}
svg.flechas {{ position: absolute; left: 0; top: 0; z-index: 1; pointer-events: none; }}
.notas4 {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; margin-top: 3mm; }}
.notas4 > div {{ background: {C['gris_s']}; border-radius: 2mm; padding: 2.5mm 3mm; font-size: 8.3pt; line-height: 1.35; }}
.notas4 > div.alerta {{ background: {C['aviso_s']}; border-left: 3px solid {C['aviso']}; }}
/* ciclo */
.ciclo {{ display: grid; grid-template-columns: repeat(6, 1fr); gap: 2.5mm; position: relative; }}
.etapa {{ border: 1.4px solid; border-radius: 2.5mm; padding: 3mm; display: flex; flex-direction: column; gap: 1.5mm; position: relative; }}
.etapa:not(:last-child)::after {{ content: '→'; position: absolute; right: -3.4mm; top: 45%; font-size: 13pt; color: {C['gris']}; font-weight: 700; }}
.e-cuando {{ font-size: 7.6pt; text-transform: uppercase; letter-spacing: 0.4px; color: {C['gris']}; font-weight: 700; }}
.e-t {{ font-size: 10pt; font-weight: 700; }}
.e-x {{ font-size: 8.4pt; line-height: 1.35; }}
.e-donde {{ margin-top: auto; font-size: 7.8pt; color: {C['gris']}; border-top: 1px dashed {C['linea']}; padding-top: 1.5mm; }}
.tres {{ display: grid; grid-template-columns: 1.2fr 1fr 1fr; gap: 3mm; margin-top: 4mm; }}
.caja {{ background: {C['gris_s']}; border-radius: 2.5mm; padding: 3mm 3.5mm; font-size: 8.5pt; line-height: 1.38; }}
.caja p {{ margin: 0 0 1.5mm; }}
.caja.aviso {{ background: {C['aviso_s']}; border-left: 3px solid {C['aviso']}; }}
.caja.aviso h3 {{ color: {C['aviso']}; }}
/* tablas */
.dos-col {{ display: grid; grid-template-columns: 1.25fr 1fr; gap: 5mm; }}
.tabla {{ width: 100%; border-collapse: collapse; font-size: 8.4pt; }}
.tabla th {{ text-align: left; font-size: 7.6pt; text-transform: uppercase; letter-spacing: 0.4px; color: {C['gris']}; border-bottom: 1.5px solid {C['texto']}; padding: 1.5mm 2mm; }}
.tabla td {{ border-bottom: 1px solid {C['linea']}; padding: 1.7mm 2mm; vertical-align: top; line-height: 1.35; }}
.nw {{ white-space: nowrap; }}
.falta td {{ font-size: 9pt; padding: 2.2mm 2mm; }}
.caja-check {{ width: 9mm; }}
.caja-check::before {{ content: ''; display: inline-block; width: 4mm; height: 4mm; border: 1.3px solid {C['gris']}; border-radius: 1mm; }}
.et {{ font-size: 7.4pt; font-weight: 700; padding: 0.5mm 2mm; border-radius: 8px; white-space: nowrap; }}
.et-producción {{ background: {C['aviso_s']}; color: {C['aviso']}; }}
.et-erp {{ background: {C['erp_s']}; color: {C['erp']}; }}
.et-decisión {{ background: {C['mano_s']}; color: {C['mano']}; }}
.et-app {{ background: {C['app_s']}; color: {C['app']}; }}
.et-despliegue {{ background: {C['gris_s']}; color: {C['gris']}; }}
'''

html = f'''<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>Integración Asistencia ↔ ERPNext</title>
<style>{CSS}</style></head><body>
{p1}{p2}{p3}{p4}{p5}{p6}{p7}
{DIBUJAR}
</body></html>'''
(AQUI / 'integracion-erp.html').write_text(html, encoding='utf-8')
print('escrito', AQUI / 'integracion-erp.html')
