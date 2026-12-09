# Guía de Permisos (qué puede hacer y hasta dónde)

Estado al 2026-09-29, `master` 74177b2 (Permisos v2: ADR-042 a ADR-045).
Sirve para revisar en dev con las cuentas de prueba, que usan la clave de dev.

> **Desde el 2026-10-06 (ADR-063), Permisos es parte de Solicitudes:** la
> persona pide "permiso" o "vacaciones" y RR.HH. elige el tipo al aprobar.
> Las vacaciones se piden con 3 días hábiles de anticipación, y anticipos y
> préstamos se piden y siguen en el mismo lugar. Ver
> [`28_GUIA_SOLICITUDES.md`](28_GUIA_SOLICITUDES.md); lo de abajo sigue
> valiendo para el flujo, el detalle y la hoja impresa.

## 1. El flujo (ADR-097, ADR-099 y ADR-100)

```
Solicitud → [Visto bueno de la sede] → Jefe (aprueba: desde ahí vale) → RR.HH. confirma → El solicitante firma la hoja y la envía → RR.HH. registra → Registrado
                  ↘ Rechazado                 ↘ Rechazado (con motivo)        ↘ Rechazado (deja de valer, hasta el registro)
Quien pidió puede cancelar mientras no esté cerrado.
```

- **El jefe aprueba y desde ahí vale** en la asistencia, el calendario y "de
  vacaciones hoy". **RR.HH. confirma** (y califica el permiso si hace falta):
  al solicitante le llega "Firma tu hoja". **El solicitante imprime la hoja**
  (desde la web o desde la app, que la abre en el navegador), la firma y la
  hace firmar por los de su flujo según su puesto (su encargado de sucursal si
  lleva visto bueno, su jefe y RR.HH.), y **la envía**: una foto desde la app o
  la web, o un PDF desde la web. **RR.HH. registra** mirando esa hoja, o con
  la de papel si se la entregaron ("Tengo la hoja firmada en papel"). Ahí
  termina todo flujo, y recién entonces va al ERP, a la planilla y al saldo de
  vacaciones. Si RR.HH. lo rechaza al confirmar o al registrar, deja de valer y
  el jefe que lo aprobó recibe el aviso.
- **La hoja impresa** sale con "ESTADO: CONFIRMADO" y todas las filas del cuadro
  de trámite resueltas: es el documento final, el que se firma y se archiva. Si
  se reimprime registrada dice "REGISTRADO" y suma la fila del registro.
- **RR.HH. se entera desde el principio** (aviso "Nuevo permiso en curso", solo
  a quien tiene el rol RR.HH.) y lo ve en "Por aprobar → En curso", pero no lo
  resuelve: no da el visto bueno ni aprueba por el jefe. Si el jefe no está,
  aprueba alguien más arriba en su cadena. Sin nadie con cuenta en la cadena,
  RR.HH. lo confirma directo (eso es la aprobación) y sigue igual: hoja firmada
  y registro.
- **Avisos al aprobar el jefe:** al área de su cargo (Configuración → Cargos,
  "Avisar también a": el notificado propio de la matriz) y a la lista fija
  ("Todo permiso aprobado se avisa a", en la misma pantalla: Gerencia General).

- **Visto bueno de la sede (ADR-097, matriz de aprobación del 29/10/2026):**
  si el cargo de quien pide lo lleva (Configuración → Cargos, "Visto bueno
  antes del jefe"), antes del jefe lo da quien ocupa ese cargo **en la misma
  sede**: al cajero de Santa Cruz, la encargada operativa de Santa Cruz. Si en
  esa sede no hay nadie con cuenta, lo dan los suplentes de ese cargo (el
  interino). Si tampoco hay, la solicitud va directo al jefe y se avisa a quien
  está arriba de ese cargo (el Jefe de Operaciones). Mientras espera, el jefe
  no la ve ni puede aprobarla; quien da el visto bueno también puede negarlo
  (queda "Sin visto bueno" con su motivo). RR.HH. lo ve en "En curso" pero no
  lo da por otro (ADR-099). Nadie da el visto bueno, aprueba ni registra su
  propio permiso, aunque sea RR.HH.

- **Quién aprueba la etapa 1:** queda anotado al crear la solicitud, según la
  cadena de mando del organigrama (ADR-023, ADR-024). Es quien ocupa el cargo
  de arriba y tiene usuario; si no hay, el jefe del área; si no, el de más
  arriba. Si nadie de la cadena tiene usuario, **no hay etapa 1**: la
  solicitud arranca en RR.HH.
- **Alta directa:** si RR.HH. o admin registran una solicitud a nombre de
  otra persona, la API la crea **ya aprobada** (caso V1), sin avisos.
- **Vacación y "a cuenta de vacación"** descuentan del saldo (ADR-022). Al
  pedir, la previa calcula días hábiles, saldo antes → después, período de la
  gestión, avisos y bloqueos. Un bloqueo impide enviar.
- Un día con permiso aprobado **no cuenta como falta** en la asistencia.

## 2. Pantallas

### 2.1 Lista `/permisos`

- **Pestañas:** Mis solicitudes (n) · Por aprobar (n, en rojo si hay) ·
  Historial. La pestaña queda en la dirección (`?pestana=bandeja` o
  `?pestana=historial`) y el detalle vuelve a ella.
- **Permisos / Vacaciones** (arriba) lleva a otra página
  (`/permisos/vacaciones`); no filtra esta lista.
- **Mis solicitudes,** agrupadas en En trámite, Aprobadas, Rechazadas y
  Canceladas. Solo salen los grupos con algo. Cada fila muestra:
  - el tipo con su ícono;
  - las fechas en palabras ("6 – 18 sep 2026 · 13 días");
  - el motivo;
  - los pasos reales (Enviado → Jefe → RR.HH.);
  - "Con Victor Manuel hace 2 días", "Con RR.HH. hace 3 h" o
    "Aprobado el 26 sep", y la etiqueta de estado;
  - Imprimir (ícono de impresora; la misma hoja que el detalle), Ver y Cancelar (solo mientras está
    pendiente).

  Tocar la fila abre el detalle.
- **Por aprobar,** para jefes, RR.HH. y admin: foto, qué pide, desde cuándo
  espera y "Te toca". Revisar abre el detalle. Aprobar pide confirmación y
  Rechazar pide el motivo.
- **Historial:** el componente de siempre, con sus filtros, a todo el ancho.
- **Columna derecha:**
  - "Tus vacaciones": disponibles, ganados, usados y en trámite, con la
    misma cuenta que la página de Vacaciones.
  - "¿Cómo funciona?", con el nombre de tu jefe.

### 2.2 Detalle `/permisos/:id`

- **Barra:** "← Permisos / Solicitud Nº X", Imprimir, el menú ⋯ (Corregir,
  Eliminar y Cancelar solicitud) y, si te toca, Rechazar y Aprobar. Corregir
  elige las fechas con el calendario de rango; Eliminar pide el motivo (ADR-141).
- **Encabezado:** tipo y duración, estado ("Esperando tu aprobación" si te
  toca), la persona con foto, área, sucursal e ID, y Desde → Hasta.
- **Recorrido horizontal:** Enviada → Jefe de área → RR.HH. → Permiso
  aprobado, con quién y cuándo. Mientras RR.HH. no resuelve, figuran todos
  sus nombres.
- **Motivo** como mensaje, el detalle (tipo, fechas, días hábiles, sucursal) y
  un mini calendario. Los puntos naranjas marcan otras ausencias del área.
- **"Si la apruebas":** saldo antes → después y quién más falta esas fechas.
- **Conversación privada:** la ven el solicitante, su jefe y RR.HH. Enter
  envía y Shift+Enter hace un salto de línea.
- **Aprobar** abre un modal con el resumen y lo que pasa después ("Pasa a
  RR.HH." o "Queda aprobada"). Volver no aprueba.
- **Cancelada o rechazada:** aviso arriba y los días tachados.

### 2.3 Nueva solicitud `/permisos/nuevo`

Cuatro pasos y un resumen fijo a la derecha:

1. **¿Para quién es?** RR.HH. y admin eligen a cualquiera. Los demás ven solo
   su nombre.
2. **¿Qué necesitas?** (ADR-063): Permiso, Vacaciones, Anticipo o Préstamo.
   El tipo del permiso lo elige RR.HH. al aprobar; solo cuando RR.HH.
   registra por otra persona aparece el desplegable con los tipos.
3. **¿Qué días?:** calendario del mes.
   - El primer toque marca el día, el segundo cierra el rango y un tercero
     empieza de nuevo.
   - Hay etiquetas con × para quitar un extremo.
   - Con un solo día aparece **¿Cuánto tiempo?** (ADR-096): *Día completo*,
     *Medio día* (por la mañana o por la tarde, con las horas de su horario)
     o, en un permiso, *Unas horas* ("Sale a las" / "Vuelve a las"). Debajo
     se ve el horario de ese día y cuánto tiempo cubren las horas, sin el
     almuerzo; si caen fuera del horario o lo tapan entero, no deja enviar.
     Las vacaciones no se piden por horas.
4. **Motivo:** mínimo 3 caracteres, sin tope, con contador.

El resumen muestra tipo, días, total, vacaciones (la previa), avisos y a quién
le llega (o "Alta directa de RR.HH."). "Enviar" queda deshabilitado hasta
completar todo. En el celular el resumen va debajo y "Enviar" queda fijo
abajo.

### 2.4 Hoja impresa

Se imprime con el botón Imprimir del detalle, el ícono de impresora de la lista o Ctrl+P en
el detalle. Sigue el formato de RR.HH. (`impresion-permiso.pdf`):
- **Encabezado en recuadros:** logo, "GEMMATEX TEXBOL S.R.L." y "RRHH-F-01"
  (texto fijo), Nº y "Página 1 de N".
- **Secciones:** I. Datos del trabajador · II. Detalle, con la duración en
  letras y el saldo · III. Motivo y quién lo presentó · Rectificaciones (si
  hubo) · IV. Cuadro de trámite · V. Firmas.
- Nota del reglamento y pie con la fecha de impresión.
- Sale en **A4 o carta** (la que tenga la impresora), en una hoja. Si el motivo
  es muy largo, pasa a la segunda y el encabezado dice "1 de 2".

## 3. Qué ve cada uno

| | Trabajador | Jefe de área | RR.HH. / admin |
|---|---|---|---|
| Mis solicitudes | ✓ | ✓ | ✓ |
| Historial | Lo suyo y lo que le tocó para el visto bueno | Lo suyo, su gente, lo que le tocó aprobar y lo del visto bueno | Toda la empresa |
| Por aprobar | Los visto buenos que le tocan, si coordina una sede | Lo que le toca (etapa 1) y sus visto buenos | Por confirmar (aprobado por el jefe, o sin jefe), por registrar (llegó la hoja firmada) y, al final, lo que espera la hoja; aparte, "En curso" (para verlo, no para resolverlo) |
| Registrar a nombre de otro | — | — | ✓ (alta directa) |
| Corregir una solicitud | — | — | ✓ |
| Eliminar una solicitud (con motivo, ADR-141) | — | — | ✓ |
| Días hábiles y saldo de otra persona | — | — (ver §5) | ✓ |
| Puntos de "otra ausencia del área" | — | Su gente | Toda la empresa, filtrada al área |

Lo que decide cada permiso es el catálogo de Configuración → Permisos
(ADR-029), no el nombre del rol.

## 4. Para probar en dev

| Cuenta | Para qué sirve |
| --- | --- |
| admin@gemmatex.com.bo | RR.HH./admin, es Jose Luis. Alta directa, corregir, aprobación final, saldo |
| victor.manuel@gemmatex.com | Jefe de Adm. y Finanzas: aprueba la etapa 1 de Jose Luis |
| brissa.asturillo@gemmatex.com | Trabajadora. Su jefa es Luz Esperanza (`conta.sinjefe@gemmatex.test`) |
| rrhh@gemmatex.com.bo | RR.HH. (Monica Ruiz) |

**Recorrido sugerido:**
1. Como Brissa, pide un permiso con goce de un día, con medio día. Mira el
   resumen: "Le va a llegar a Luz Esperanza → RR.HH.".
2. Como Luz Esperanza, entra a Por aprobar, toca Aprobar, lee el modal
   ("Pasa a RR.HH.") y confirma.
3. Como admin, abre el detalle, toca Aprobar ("Queda aprobada") e imprime.
4. Como admin, en Nueva solicitud elige a Brissa: el resumen dice "Alta
   directa".
5. Borra tus pruebas desde la base de dev (tablas `permiso`, `auditoria`
   donde `entidad = 'permiso'`, y `notificacion_outbox` por
   `payload->>'permisoId'`). **Nunca en producción.**

## 5. Hasta dónde llega (límites hoy)

- **Días sueltos:** no se pueden elegir días no seguidos; la API guarda un
  rango desde–hasta. Para días sueltos, una solicitud por tramo.
- **Medio día y unas horas, en un solo día:** para varios días, días enteros.
  Las solicitudes de antes de ADR-096 con medio día no dicen la mitad: cubren
  el día entero, como entonces. Un permiso por horas es de hasta 8 horas y no
  puede tapar todo el horario del día (para eso, el día completo).
- **El jefe no ve el saldo de otra persona:** `/vacaciones/previa` calcula para
  otra persona solo si quien mira gestiona vacaciones. Al jefe no se le
  muestran días hábiles ni saldo ajenos.
- **"También fuera esas fechas":** solo cuenta ausencias aprobadas (la capa de
  ausencias de la agenda, ADR-025). El trabajador no la ve.
- **Hoja impresa:**
  - La razón social y el código del formato son texto fijo.
  - No sabe si quien presentó la solicitud es el mismo trabajador, así que
    dice solo "Presentado por".
  - En una solicitud ya aprobada, el saldo que imprime es el del momento de
    imprimir y lo que descontó, porque el saldo del día de la aprobación no
    se guarda.
- **Cancelar solicitud** no pide confirmación (Aprobar sí, ADR-045).
- **Avisos:** solo dentro de la app, igual que la agenda.
