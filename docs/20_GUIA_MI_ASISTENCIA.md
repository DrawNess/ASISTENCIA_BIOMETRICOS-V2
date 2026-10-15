# Guía de Mi asistencia (qué puede hacer y hasta dónde)

Estado al 2026-09-29, `master` 74177b2 (ADR-040 y ADR-041). Es la página de
autoservicio del trabajador: cada uno ve **lo suyo**, del mes elegido.

## 1. Qué hay en la pantalla

- **Encabezado:** "Mi asistencia", el mes con ‹ ›, **Exportar** (todavía no
  disponible) y **+ Solicitar permiso** (lleva a `/permisos/nuevo`).
- **Resumen en tres columnas:**
  - **Porcentaje de asistencia:** asistidos sobre días laborables, con la
    variación contra el mes anterior.
  - **Barra apilada:** completos, sin marca y faltas. Tocar un tramo filtra la
    tabla. Debajo van el retraso, los permisos con su rango y las horas contra
    las esperadas.
  - **Horas por semana:** barras con el valor en la más alta; en las demás, al
    pasar el mouse.
- **"Tu mes de un vistazo":** un calendario con un color por estado del día,
  la leyenda con conteos y las horas de cada día. Tocar un día lo muestra en
  "Detalle del día"; doble clic abre el panel.
- **"Requiere tu atención":** faltas y días a revisar. Filtra la tabla, o abre
  el formulario o el detalle si hay uno solo.
- **Tabla del mes:** filtros con conteo. Tocar una fila abre el panel.

## 2. Estados del día

Se calculan en la web (`estado-dia.ts`) con lo que ya manda `/mi-asistencia`:

| Estado | Cuándo |
|---|---|
| Asistió | Entrada y salida, sin retraso |
| Retraso | Llegó tarde (los minutos son los del motor) |
| Sin salida | Hay entrada y falta la salida |
| Revisar | Salida sin entrada, o el motor lo marcó |
| Falta | Día laborable sin marcas ni permiso |
| Permiso | Con permiso aprobado (no cuenta como falta) |
| Feriado / Descanso | No se esperaban marcas |
| En curso | Hoy, con la entrada marcada |

Los días que vienen no tienen estado: **no son faltas todavía**. Por eso el
resumen cuenta hasta hoy, a diferencia del resumen de la API, que cuenta como
falta los días laborables que faltan del mes.

## 3. Panel del día

Se abre desde el calendario (doble clic), la tabla o "Requiere tu atención".
En la computadora sale desde la derecha y en el celular sube desde abajo.
- **Navegación:** ‹ › y las flechas del teclado cambian de día. Se cierra con
  ✕, Esc o tocando el fondo.
- **Línea de tiempo de 07 a 20 h:** el horario esperado punteado y lo
  trabajado en verde. Debajo, horas, retraso y salida antes, y "Horas de
  más" cuando se trabajó por encima del horario, con "Pedir el pago de horas
  extra" que abre la solicitud con ese día elegido (ADR-070, guía
  [`31_GUIA_HORAS_EXTRA.md`](31_GUIA_HORAS_EXTRA.md)).
- **Marcas del día:** entrada, almuerzo y salida. Las que faltan dicen "Sin
  marcar · esperada 08:30", y las de sobra también aparecen.
- **Origen de cada marca:** "Biométrico · Oficina Central" (el equipo va en la
  ayuda), "Celular" o "Manual · la agregó RR.HH." con su motivo.
- **Historial de cambios:** las marcas que RR.HH. agregó o borró ese día, con
  quién, cuándo y el motivo.

Ese detalle sale de `GET /mi-asistencia/dia?fecha=AAAA-MM-DD` (ADR-041): solo
lectura, y el empleado sale de la sesión.

## 4. Para probar en dev

- Cualquier cuenta de empleado sirve (todas tienen la clave de dev). Mira un
  mes con marcas, por ejemplo `brissa.asturillo@gemmatex.com`.
- **Para ver una marca manual con su historial:**
  1. Como admin, entra a Reportes → el reporte de la persona → **Editar
     marcas** → Agregar, con motivo.
  2. Entra como esa persona y abre el panel de ese día: la marca dice
     "Manual · la agregó …" y aparece en el historial.
  3. Borra la marca de prueba al terminar.

## 5. Hasta dónde llega (límites hoy)

- **Sin "Justificar":** a pedido del usuario no hay botón ni enlace para
  justificar. Para pedir permiso está "+ Solicitar permiso".
- **"Solicitar corrección"** (en el panel) y **"Exportar"** avisan "Todavía
  no disponible": no hay flujo detrás.
- **Marcar entrada desde la web** no existe a propósito. La marcación desde la
  calle es una app aparte, pendiente de diseño.
- **Horas:** las del motor (`04_MOTOR_V2.md`). Esta página no recalcula
  retrasos ni horas.
