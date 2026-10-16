# Design System — evolución Gemmatex

> Decisión: **evolución, no ruptura.** Se mantiene la identidad de V1
> (paleta azul/navy, logo, sensación limpia) pero se renueva el layout y los
> componentes. Base técnica: **Tailwind 4 + PrimeNG en modo Tailwind**
> (unstyled + plugin `tailwindcss-primeui`), pintado con tokens Gemmatex
> (ADR-012: librerías hechas antes que componentes propios). Componentes
> propios SOLO para lo que es marca. **Toda la configuración se opera en
> modales.**

## 0. Librerías de UI (concretas)

| Necesidad                                                  | Librería                                        | Nota                                                               |
| ---------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------ |
| Tablas (orden, filtro, paginación, virtual scroll, export) | **PrimeNG Table**                               | La vista de reportes y todas las listas                            |
| Modales / confirmaciones                                   | **PrimeNG Dialog + ConfirmDialog**              | Wrapper propio fija tamaños y estilo una vez                       |
| Toasts / notificaciones UI                                 | **PrimeNG Toast**                               | Feedback de acciones; la campana in-app es nuestra (lee el outbox) |
| Datepicker / rangos / hora                                 | **PrimeNG DatePicker**                          | Solicitud de permisos, filtros de reporte                          |
| Stepper del flujo de permisos                              | **PrimeNG Stepper**                             | solicitado → jefe → RRHH                                           |
| Selects con búsqueda, tabs, skeletons, badges              | **PrimeNG** (Select, Tabs, Skeleton, Badge/Tag) |                                                                    |
| **Gráficos**                                               | **Chart.js** vía PrimeNG Chart                  | Tendencias de retrasos por mes, asistencia por área, ranking       |
| Iconos                                                     | **Lucide** (`lucide-angular`)                   | Stroke, consistente con la estética                                |
| Fechas en UI                                               | date-fns (la misma del dominio)                 |                                                                    |

Propios (identidad/dominio): shell (topbar+sidebar), login split-screen,
planilla imprimible, timeline de jornada, calendario de asistencia mensual.

---

## 1. Tokens (Tailwind 4 `@theme`)

La paleta de V1 se traslada literal a tokens; todo color/radio/sombra sale
de aquí (white-label = redefinir esta capa por empresa):

```css
@theme {
  --color-primary: #004ab1; /* gx-primary  */
  --color-primary-dark: #003a8a;
  --color-navy: #00123c;
  --color-ink: #233451; /* texto */
  --color-muted: #57606a;
  --color-bg: #f6f8fa;
  --color-surface: #ffffff;
  --color-border: #d8dee4;
  --color-border-soft: #e1e7f0;
  --color-hover: #f6f9fd;
  --color-active: #eef6ff;
  --color-danger: #d10000;
  --color-danger-bg: #fff1f1;
  --color-warn: #8a5a00;
  --color-warn-bg: #fff7e0;
  --color-success: #1a7f37;
  --color-success-bg: #ddf4e4;
  /* filas especiales de reportes (V1) */
  --color-row-sabado: #fff7e0;
  --color-row-domingo: #f1efff;
  --color-row-feriado: #e0f2fe;
  --color-report-border: #b6c4d6;

  /* Paleta de acentos para graficas y KPIs — clara y amigable, inspirada en
     los colores de los paneles de referencia (docs/ref/), armonizada con el
     azul Gemmatex. Se usa en donuts, barras, tiles y colores de sucursal. */
  --color-chart-1: #004ab1; /* azul Gemmatex (serie principal) */
  --color-chart-2: #29a8e0; /* celeste */
  --color-chart-3: #21b0a0; /* verde agua */
  --color-chart-4: #f5c33b; /* amarillo */
  --color-chart-5: #f28c38; /* naranja */
  --color-chart-6: #6abf69; /* verde */
  --color-chart-7: #8b7fd4; /* violeta suave */
  --color-chart-8: #e05d5d; /* rojo suave (solo valores negativos) */

  --radius-card: 12px;
  --radius-control: 8px;
}
```

Uso de la paleta de acentos:

- **KPIs del dashboard** — cada tile lleva su acento (como los chips de
  colores del panel de referencia claro): presentes = verde agua, sin
  marcar = amarillo, con permiso = celeste, ausentes = rojo suave,
  salieron = azul, retrasos = naranja. Fondo claro del acento + numero en
  el color pleno: amigable, no chillon.
- **Sucursales** — cada sucursal recibe un color estable de la paleta
  (asignado al crearla, editable). Ese color la identifica en TODAS las
  graficas comparativas y en su fila de la comparativa. Con mas sucursales
  en Bolivia, se distinguen de un vistazo.
- **Graficas** — series en el orden de la paleta; el rojo suave se reserva
  para lo negativo (minutos de retraso, ausencias).
- Los colores semanticos de estado (danger/warn/success) siguen siendo los
  de V1; la paleta chart es para datos, no para estados.

- **Tema oscuro:** variante `.dark` que redefine los tokens (bg navy-profundo,
  surfaces elevadas). Toggle en el menú de usuario. Verificar contraste AA de
  danger/warn en oscuro.
- **White-label (fase comercial):** `empresa.branding` (JSONB) inyecta
  overrides de estos tokens + logo. Gemmatex es el default.
- **Logo local** en `/assets` (V1 lo cargaba de un hosting externo — se corrige).

## 2. Shell: topbar + sidebar clara (V1 renovado)

Estructura que los usuarios ya conocen, modernizada:

```
+------------------------------------------------+
| [menu]  [LOGO GEMMATEX]    [notif 3]  Rol · JP |  topbar blanca sticky
+-----------+------------------------------------+
| Inicio    |                                    |
| Mi asist. |      contenido segun rol           |
| Empleados |                                    |
| Reportes  |                                    |
| Permisos 2|                                    |
| Equipos   |                                    |
| --------- |                                    |
| Config.   |                                    |
+-----------+------------------------------------+
  (cada item con su icono Lucide a la izquierda)
```

Novedades sobre V1:

| Cambio                    | Detalle                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Iconos en el sidebar      | Lucide (stroke), color muted → primary en activo; ítem activo con borde izquierdo azul (como V1)                               |
| Sidebar filtrada por rol  | El trabajador ve 3 ítems; el admin todo. No hay ítems deshabilitados "de adorno"                                               |
| Badges de bandeja         | Contador en "Permisos" para jefe (por aprobar) y RRHH (etapa final)                                                            |
| Campana de notificaciones | In-app: permisos que avanzan, equipo offline, reloj desfasado                                                                  |
| Menú de usuario           | Avatar con iniciales, rol como pill (colores V1: admin rojo, rrhh ámbar...), tema oscuro, cerrar sesión                        |
| Colapso                   | A solo-iconos en desktop; drawer en móvil (mismo patrón V1 mejorado)                                                           |
| Login                     | Split-screen de V1 (gradiente + patrón de puntos + tarjeta) se conserva — es la firma visual — con campo **email corporativo** |

## 3. Configuración en modales (decisión del usuario)

Patrón único para TODA la configuración: **página = tabla + botón "Nuevo";
crear/editar = modal; borrar = ConfirmDialog.** Nada de páginas de formulario
sueltas.

| Sección (solo admin) | Modal                                                                                                                                          |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Turnos               | Editor de bloques N (agregar/quitar bloque, horas inicio/fin, preview visual del día). Si no cabe cómodo → variante fullscreen del mismo modal |
| Horarios semanales   | Grid Lun–Dom asignando turno por día                                                                                                           |
| Patrones rotativos   | Secuencia de días del ciclo + fecha ancla                                                                                                      |
| Tolerancias          | Ámbito (empresa/sucursal/empleado) + minutos + vigencia                                                                                        |
| Feriados             | Fecha, nombre, recargo                                                                                                                         |
| Áreas                | Nombre, color, **jefes** (titular/suplente)                                                                                                    |
| Usuarios             | Email corporativo, rol, vínculo con empleado, canEditMarks                                                                                     |
| Dispositivos         | Alias, sucursal, TZ, **horario propio del equipo** (ADR-013); acciones: resync histórico, estado de comandos                                   |
| Empresa              | Nombre, TZ, branding (white-label, fase comercial)                                                                                             |

Todo sobre PrimeNG (Dialog, ConfirmDialog, Table, DatePicker, Toast) con el
tema Gemmatex de `libs/ui` — no se construye ninguno de estos desde cero
(ADR-012).

## 4. Dashboards por rol (rediseñados)

Inspiración: los dos paneles de referencia guardados en
`docs/ref/dashboard-ref-oscuro.png` y `docs/ref/dashboard-ref-claro.png`.
**De ahí se toma SOLO la estructura** (decisión del usuario): la fila de
tiles KPI con icono y número grande, las barras de puntualidad en minutos
(positivo/negativo), los donuts de ausencias y retrasos, y los bloques de
"excepciones" y "solicitudes pendientes". **La línea gráfica es la nuestra:
tema claro Gemmatex, colores claros y amigables** — superficies blancas,
fondo `#f6f8fa`, azul/navy de marca, y la paleta de acentos del § 1 (que
recoge los colores de referencia que gustaron) para gráficas y KPIs. El
tema oscuro queda como preferencia opcional del usuario (§ 1), no como el
look del dashboard.

Principios:

1. **Todo número es clickeable** — cada tile/segmento lleva a la lista
   filtrada que lo explica (drill-down). Un dashboard que no responde
   "quiénes son" es decoración.
2. **Selector global de sucursal y de fecha/rango** en la cabecera. Con más
   sucursales en Bolivia (punto del usuario), comparar sucursales es una
   vista de primera clase, no un filtro escondido.
3. Los datos salen de `jornada_calculada` (motor) — el dashboard nunca
   calcula por su cuenta.

### 4.1 RRHH / Admin (empresa completa)

```
+----------------------------------------------------------------------+
| Sucursal: [ Todas v ]        Rango: [ Hoy v ]                        |
+----------------------------------------------------------------------+
| (donut)      | Presentes | Sin marcar | Permiso | Ausentes | Salieron|
| % asistencia |   142     |    12      |    5    |    8     |   96    |
|  del dia     |           |            |         |          |         |
+--------------------------------+-------------------------------------+
| Puntualidad por dia            | Minutos de retraso por dia (mes)    |
| barras +/- min vs hora entrada | barras; hover: quienes y cuanto     |
+--------------------------------+-------------------------------------+
| Ausencias ultimos 7 dias       | Retrasos por sucursal               |
| (donut por dia)                | (donut / barras comparativas)       |
+--------------------------------+-------------------------------------+
| COMPARATIVA POR SUCURSAL                                             |
| Sucursal | Presentes | Retrasos hoy | Min. acum. mes | Equipos       |
| Oficina  |  58/60    |  3 (35 min)  |     420        | 2 online      |
| Llojeta  |  30/32    |  1 (12 min)  |     150        | 1 online      |
| (fila clickeable -> dashboard filtrado a esa sucursal)               |
+----------------------------------+-----------------------------------+
| Excepciones de hoy               | Solicitudes pendientes            |
| [Llegadas tarde: 6]              | [Permisos en jefe de area: 4]     |
| [Salidas tempranas: 2]           | [Permisos en RRHH: 2]             |
| [Dias REVISAR: 3]                | [Marcas manuales recientes]       |
+----------------------------------+-----------------------------------+
| (solo admin) Salud de equipos: card por dispositivo                  |
| [OF-Principal online 09:41] [LLJ-Puerta online 09:40] [reloj +3s]    |
+----------------------------------------------------------------------+
```

Equivalencias con las referencias: la fila de tiles y el donut de
"% asistencia" vienen del panel oscuro (Statistics / Checked in / On Leave /
Checked Out); "Puntualidad por dia" es su "On Time Check-in" en minutos;
"Excepciones" y "Solicitudes pendientes" son sus bloques "Exceptions" y
"Pending Requests" conectados al flujo de permisos nuestro; los donuts de
ausencias y retrasos vienen del panel claro (Absentees / Late Comers).

### 4.2 Jefe de área

Mismo patrón, alcance = su(s) área(s): tiles del día (presentes, sin marcar,
con permiso, ausentes), bandeja de permisos por aprobar arriba (es su acción
principal), barras de minutos de retraso por día del equipo, ranking del mes
por empleado (barras horizontales), donut de ausencias de 7 días.

### 4.3 Trabajador ("Mi asistencia")

Tiles personales: minutos de retraso del mes, faltas, permisos usados/saldo,
horas extra. Marcas de hoy en timeline, calendario mensual coloreado,
mini-gráfica de sus minutos por semana, estado de sus solicitudes con
stepper. Mobile-first.

"Minutos de retraso de cada uno" queda cubierto en tres niveles: el propio
(trabajador), por equipo (jefe) y global/por sucursal (RRHH/admin) — siempre
calculados por el mismo motor, con drill-down a la planilla del empleado.

## 5. Vistas que se conservan de V1 (evolucionadas)

- **Planilla imprimible por empleado** — misma estructura de tabla con bordes
  `--color-report-border`, banda de título, resumen final navy, filas
  sábado/domingo/feriado coloreadas, badge REVISAR. Rehecha como componente
  Angular con el mismo print CSS (una hoja por mes). Es el entregable que
  RRHH imprime y firma: debe verse igual.
- **Reporte general** — tabla por área con subtotales y gran total navy.
- **Tabla de marcas recientes** en vivo (dashboard RRHH/admin).
- **Excel** — mismo formato openpyxl reproducido con exceljs.

## 6. Vistas nuevas

| Vista                | Para        | Nota                                                                                                                           |
| -------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Mi asistencia        | trabajador  | Calendario mensual coloreado (verde ok / rojo retraso / gris no laborable / celeste feriado / ámbar REVISAR) + detalle por día |
| Solicitud de permiso | todos       | Modal: tipo, rango (medio día), motivo; muestra saldo de vacaciones si aplica                                                  |
| Bandeja de permisos  | jefe / rrhh | Lista con estado del flujo (stepper: solicitado → jefe → RRHH), aprobar/rechazar con comentario                                |
| Timeline de jornada  | rrhh/admin  | Barra del día con marcas asignadas vs esperadas — explica visualmente los REVISAR                                              |
| Salud de equipos     | admin       | Cards por dispositivo: estado, última señal, offset de reloj, comandos en cola                                                 |
| Timesheet mensual    | jefe/rrhh   | Grid empleados × días del mes, celdas coloreadas                                                                               |

## 6.1 Iconos (atribucion obligatoria)

Los iconos de navegacion son **Solar (linear)**, de 480 Design:
https://www.svgrepo.com/collection/solar-linear-icons/

Estan bajo **CC BY 4.0**, que **exige dar credito de forma visible**. Antes de
vender el sistema hay que mostrarlo en algun lugar accesible (pantalla
"Acerca de", pie de la app o manual). Texto sugerido:

> Iconos: Solar Icons por 480 Design (CC BY 4.0)

Se extraen a `apps/web/src/app/core/iconos.ts` y se dibujan con el componente
`app-icono`, asi no hay dependencia en tiempo de ejecucion. Para sumar uno:

    curl "https://api.iconify.design/solar.json?icons=NOMBRE-linear"

Si en algun momento se prefiere no arrastrar la atribucion, Phosphor (MIT)
tiene un trazo parecido y no pide credito.

## 7. Reglas de calidad visual

- Tipografía: la pila del sistema (`--font-sans` en `styles.css`: -apple-system,
  Segoe UI, Roboto, Helvetica, Arial). Se había planeado Inter; quedó la del
  sistema, que es la que usan todas las páginas, también las v2 (§8).
- Densidad: compacta en tablas (RRHH vive en ellas), cómoda en forms.
- Todos los estados: loading (skeletons), vacío (EmptyState con acción),
  error (Toast + retry). V1 no los tenía y se nota.
- `focus-visible` en todo; navegable por teclado (modales atrapan foco, ESC
  cierra — como el modal de V1).
- Responsive real: el trabajador usará el celular para ver su asistencia y
  pedir permisos. Las vistas de trabajador se diseñan mobile-first.
- **Sin emoticones** en la interfaz, textos del sistema y documentación
  (regla del proyecto). Los estados se comunican con color, iconos Lucide y
  texto.

## 8. Páginas v2 (según maquetas, 2026-09)

Desde el Inicio v2 (ADR-033), las páginas principales se rehicieron siguiendo
maquetas HTML del usuario: Inicio, Agenda, Anuncios, Mi asistencia y
Permisos, con lista, detalle, nueva solicitud y hoja impresa (ADR-033 a
ADR-045). Todas siguen el mismo patrón.

### 8.1 Reglas

- **La maqueta se adapta al flujo y a la API que existen.** Lo que la maqueta
  muestra y el sistema no tiene se omite, o se adapta a lo que hay, y se avisa.
  No se agregan funciones "porque están en el dibujo" (ej.: chips de filtro de
  Permisos, "Mañana/Tarde", "Asistiré").
- **No se tocan** el menú lateral, el encabezado, el backend, las rutas ni los
  cálculos, salvo una excepción aprobada, como `GET /mi-asistencia/dia`
  (ADR-041).
- **La fuente es la de la app,** no la de la maqueta (Nunito Sans).
- **Áreas como punto de color, no como pastilla.** El usuario no quiere chips
  de color para las áreas.
- **Todo en español,** sin emoticones (§7).
- **Si un dato no se puede calcular con la API actual para quien mira,** se
  oculta y se deja escrito en el ADR (ej.: el saldo ajeno para un jefe,
  ADR-042).

### 8.2 Cómo se arma una página v2

- **Contenedor propio:** cada página cuelga de una clase (`.inicio-v2`,
  `.agenda-v2`, `.anuncios-v2`, `.asistencia-v2` o `.permisos-v2`), con su
  hoja de estilos al lado del componente, importada desde `styles.css`. Así no
  toca a las demás páginas.
- **Variables compartidas:** los colores y las medidas de las maquetas son
  variables `--gx-*` (`--gx-azul`, `--gx-texto`, `--gx-gris`, `--gx-borde`,
  `--gx-fondo`, `--gx-verde`, `--gx-naranja`, `--gx-texto-sm`…) definidas una
  vez en `inicio-v2.css` para todos los contenedores v2.
  - Adentro también se redefinen los tokens de Tailwind y de PrimeNG
    (`--color-gx-primary`, `--p-button-primary-background`…), para que los
    componentes reutilizados tomen el mismo estilo.
  - Una página nueva se suma a ese selector.
- **Prefijo corto por página:**
  - `iv-` para Inicio, `ag-` para Agenda, `an-` para Anuncios, `as-` para Mi
    asistencia;
  - en Permisos, `pm-` para la lista y las piezas comunes, `pd-` para el
    detalle y `pn-` para la nueva solicitud;
  - la hoja impresa usa `hoja-*`.
- **Piezas comunes:**
  - tarjeta blanca con radio 16 y borde `--gx-borde`;
  - título de sección (17 px, 800, azul);
  - etiqueta en mayúsculas de 11 px;
  - botones de 40 px (primario azul, suave con borde);
  - pastillas de estado de 26 px (amarillo: espera; verde: aprobado; rojo:
    rechazado; gris: cancelado).
- **Pantalla completa:** las páginas v2 van sin el ancho máximo del shell. La
  lista `pantallaCompleta` está en `core/shell/shell.ts` y en Permisos usa una
  expresión exacta: `/permisos`, `/permisos/<nº>` y `/permisos/nuevo`, pero no
  `/permisos/vacaciones`.
- **Diálogos:** siguen siendo de PrimeNG (`p-dialog`), con utilidades de
  Tailwind adentro.
- **Anchos de referencia:** se comparan con la maqueta a 1440 y 1920 px, y se
  revisan 1100 y 390 px (celular, sin scroll horizontal).
  - Por debajo de 1100 px la columna derecha pasa abajo.
  - Por debajo de 768 px todo va en una columna.

### 8.3 Impresión

- **Reportes:** hoja oficio (`@page` general).
- **Hoja de permiso:** tiene su página con nombre (`@page permiso`, tamaño
  `auto`), así que sale en A4 o carta. Sus estilos (`hoja-*`) viven fuera de
  `@media print`, para poder medir una copia y contar las páginas antes de
  imprimir (ADR-044).
- En toda impresión se ocultan los avisos flotantes (`p-toast`) y el fondo
  gris de la app.

## 9. Cómo escribimos (ADR-071)

Lo que la persona ve en la web, la app del celular y los mensajes de la API
sigue estas reglas. El código y los comentarios pueden seguir como están.

| Regla | Sí | No |
|---|---|---|
| Trato de "tú" | tienes, puedes, revisa, elige, súbela | tenés, podés, revisá, elegí, subila, "vos" |
| Marcar y marcas | Mis marcas, Ver mis marcas, Sin marcar, ¿ya marcaste? | fichar, fichaje, Mis fichajes, No han fichado |
| La gente a cargo es el equipo | Mi equipo, Estado de mi equipo, Reportes de mi equipo | mi gente |
| Los relojes son los biométricos | Biométricos (menú), Equipos biométricos (página), Biométrico · Oficina Central | Equipos, a secas, en el menú |
| Recursos Humanos con puntos | RR.HH. | RRHH |
| Con tildes | área, día, período, está | area, dia, periodo, esta |

- **"Gente a cargo"** se queda en el organigrama (Configuración), donde
  "equipo" sería ambiguo con los equipos biométricos.
- **El rol en el código sigue siendo `rrhh`:** la regla es solo para el texto
  que se ve.
- **Si "RR.HH." cierra la frase,** no se agrega otro punto: "lo aprueba
  RR.HH."
