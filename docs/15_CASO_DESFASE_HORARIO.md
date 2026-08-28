# Caso: el desfase horario de los equipos nuevos (tesis paso a paso)

> Cómo se diagnosticó y resolvió, entre el 27 y el 28 de agosto de 2026, el
> problema de "las marcas de Satélite no se llenan en la ficha". Escrito como
> caso de estudio: síntoma → hipótesis → evidencia → causa raíz → solución →
> verificación. Todo lo citado es evidencia real de producción. Referencias:
> doc 14 § 10 (protocolo), doc 09 § 5 (trampa), ADR-014..016.

---

## 1. El síntoma

Tras instalar los dos M2F PRO-UD de El Alto (Ceibo y Satélite), RRHH reportó:

- La **ficha de asistencia de Satélite no se llenaba**: el segundo horario
  salía vacío y las horas trabajadas en 0.
- Retrasos "raros" en los empleados de esas sucursales.
- Además, en la ficha de un empleado de Santa Cruz (Alejandro) la fila del
  día se estiraba por la cantidad de marcas.

Tres síntomas que parecían uno. Resultaron ser **tres problemas distintos que
se sumaban**, y uno de ellos tenía la raíz en nuestro propio servidor.

## 2. Diagnóstico paso a paso

### Paso 1 — ¿Llegan las marcas? (descartar la ingesta)

```
 sn            | alias            | marcas | ultima_marca
 BWS5252200024 | El_ALTO-SATELITE |     15 | 2026-08-27 14:33:40
```

Sí llegaban, y la sucursal tenía 2 empleados activos. **No era un problema de
recepción**: era de cálculo o de datos.

### Paso 2 — ¿Están bien los horarios? (la cadena ADR-013)

Cada equipo nuevo tenía su horario propio (`CEIBO`, `SATELITE-HORARIO`), y
los empleados lo heredaban por su equipo habitual. La cadena de resolución
(personal → equipo → sucursal → empresa) estaba correcta. Pero al abrir el
detalle del turno de Satélite apareció el **primer problema**:

```
 SATELITE-HORARIO | 09:10-13:00 · 01:30-18:30
```

El segundo bloque decía **01:30** en vez de 13:30 (typo de carga). Para el
motor, un bloque que empieza *antes* de que termine el anterior cruza
medianoche: interpretó "regreso a la 1:30 **de la madrugada siguiente**,
salida a las 18:30 **del día siguiente**". Las marcas de la tarde quedaban
huérfanas y las horas en 0. Reproducido con el motor puro y las marcas reales
de Marian del 27/08:

```
TURNO ACTUAL (01:30):    entrada=10:12  salida_alm=11:31  regreso=—      salida=—      horas 0
TURNO CORREGIDO (13:30): entrada=10:12  salida_alm=11:31  regreso=13:29  salida=19:37  horas 7.47
```

### Paso 3 — Las horas de las marcas no cuadran

Aun con el turno corregido, las horas eran sospechosas: marcas del día de la
instalación a las **19:25, 19:58, 20:12** (los equipos se instalaron a media
tarde). Hipótesis: **el reloj de los equipos está corrido**.

### Paso 4 — Medirlo, no suponerlo

Comparé, para cada push en tiempo real, la **hora de llegada al servidor**
(timestamp del log de pm2, hora Bolivia) con la **hora que trae la marca**:

```
Satélite:  llega 13:33:40  →  marca dice 14:33:40   (+1 h exacta)
Ceibo:     llega 13:29:18  →  marca dice 14:29:18   (+1 h exacta)
SenseFace: llega 13:39:40  →  marca dice 13:39:53   (correcto)
```

Conclusión: **los dos M2F tenían el reloj exactamente +1 hora**; el SenseFace
y los MB-VL estaban bien. Un desfase de exactamente 60 minutos no es deriva
de reloj: es **zona horaria** (GMT-3 en vez de GMT-4).

### Paso 5 — Hacer visible el problema (para siempre)

Antes de la causa raíz, se cerró el agujero de visibilidad: el schema tenía
el campo `dispositivo.clockOffsetS` reservado "para detectar relojes
desfasados" y nunca se había implementado.

- **Receptor**: en cada push en tiempo real (lotes de ≤ 3 marcas — un dump
  histórico trae horas viejas y no dice nada del reloj) calcula
  `hora de la marca − hora real en la zona de la sucursal` y lo persiste si
  cambió ≥ 60 s y está dentro de ±26 h.
- **Equipos (web)**: etiqueta roja **"Reloj +1h"** con el remedio en el
  tooltip.

Primer deploy → producción midió sola: Ceibo `+3600`, Satélite `+3600`,
Illampu `-4`. La hipótesis quedó confirmada con números.

### Paso 6 — La causa raíz está en el servidor, no en el equipo

Investigando el protocolo (spec oficial *Attendance PUSH V4.0*, manual de
BioTime, código probado en hardware):

- Los firmwares 2.x (M2F, MB-VL) **no tienen comando de hora**. Sincronizan
  su reloj solos con el header HTTP **`Date:`** (GMT) de cada respuesta del
  servidor y lo convierten a hora local con el parámetro **`TimeZone=`** que
  el servidor manda en el **handshake**.
- Nuestro handshake **nunca mandó `TimeZone`**. Sin él, cada equipo usa la
  zona configurada en su menú — y los M2F vienen de fábrica en **GMT-3**.
- Consecuencia clave: **corregir el reloj a mano en el equipo no sirve** — en
  la siguiente sincronización vuelve a quedar +1 h. Por eso el problema
  parecía "reaparecer".

Es decir: el equipo hacía exactamente lo que el protocolo dice; el que
faltaba a su parte era el servidor. Formato del parámetro (spec § 6): entero;
entre -12 y 12 son horas; fuera de ±60 son minutos (`330` = UTC+5:30).

### Paso 7 — La solución

1. `buildHandshakeResponse` (y el intercambio `/iclock/push` de 3.x) mandan
   **`TimeZone=-4`**, derivado de la zona horaria de la **sucursal del equipo**
   (`sucursal.timezone` → `empresa.timezone` → `America/La_Paz`), con la
   regla horas/minutos de la spec. Con tests.
2. El desfase medido en el paso 5 queda como **alarma permanente**.
3. Deploy.

### Paso 8 — "Hice el deploy y no se movió nada"

El `TimeZone` viaja **solo en el handshake**, y en el log de nginx quedó
claro que los M2F **no habían hecho handshake desde la instalación**: este
firmware solo lo hace al arrancar (Illampu, en cambio, lo hace cada pocos
minutos). Solución sin reiniciar: el comando **`CHECK`** del protocolo 2.x
obliga al equipo a rehacer el handshake.

```
INSERT INTO comando_dispositivo (dispositivo_id, cmd) SELECT id, 'CHECK' ...
→ 11:52:55  BWS5252200178  handshake  tzMin=-240   ack_ok
→ 11:52:59  BWS5252200024  handshake  tzMin=-240   ack_ok
```

Primera vez que se usó un comando de administración remota en producción.

### Paso 9 — Verificación con marcas reales

- **Satélite**: la siguiente marca real (Marian, 11:56) midió **desfase 0**.
  Reloj corregido sin tocar el equipo.
- **Ceibo**: pendiente de su próxima marca (nadie marcó desde el `CHECK`).
- **Prueba no planeada**: ese mismo día se conectó un **sexto equipo**
  (SenseFace 2A nuevo) con el reloj **+55 min** de fábrica. En su primer
  handshake con el `TimeZone` nuevo se autocorrigió a +111 s. Confirma que
  la solución cubre también a la generación 3.x y a cualquier equipo futuro.

### Paso 10 — Reparar los datos que quedaron mal

- **Turno de Satélite**: `01:30 → 13:30` (dato; SQL o desde la web).
- **Marcas +1h ya guardadas** en Ceibo/Satélite (anteriores al handshake de
  las 11:52 del 28/08): `punch_local`/`punch_time − 1 hour` para
  `dispositivo_id IN (6,7)`. La ingesta es idempotente y no hay duplicados.
- Marcas de prueba del SenseFace nuevo (pin 1 "Admin", +55 min): borrar.

### Paso 11 — Que no vuelva a pasar

- **Validación de turnos** (API): un bloque de más de 14 h o de duración cero
  se rechaza con mensaje claro ("Bloque 01:30-18:30 dura 17 h: revisá las
  horas (¿AM/PM?)"). Los nocturnos 22:00–06:00 siguen válidos.
- **Ficha del empleado**: las marcas extra se muestran 3 + badge `+N` con
  tooltip (un equipo en modo acceso registra cada pasada por la puerta).
- **Detección + alarma de reloj** permanente en Equipos.
- **`TimeZone` en el handshake** para cualquier equipo, de cualquier
  generación, desde su primer contacto.

## 3. Por qué pasó (causas raíz, en orden de peso)

| # | Causa | Tipo | Dónde estaba |
| --- | --- | --- | --- |
| 1 | El servidor no mandaba `TimeZone` en el handshake; los equipos 2.x dependen de él para pasar la hora GMT del `Date` a local | **Nuestra** | receptor |
| 2 | Los M2F vienen de fábrica en GMT-3 (Argentina/Brasil) | Del fabricante | equipo |
| 3 | Typo `01:30` en el segundo bloque del turno de Satélite | Carga de datos | configuración |
| 4 | Ningún control en el editor de turnos contra bloques absurdos | **Nuestra** | API |
| 5 | Sin medición del reloj: el campo `clockOffsetS` existía en el schema pero no estaba implementado | **Nuestra** | receptor/web |

Las causas 1, 4 y 5 eran nuestras y están cerradas en código. La 2 ya no
importa (el servidor manda la zona). La 3 es un dato que se corrige una vez.

## 4. Lecciones

1. **Medir antes que suponer.** "Está +1 h" salió de comparar timestamps de
   log contra marcas, no de una intuición; y +60 min exactos apuntó a zona
   horaria, no a un reloj gastado.
2. **El servidor es la autoridad de hora** en este protocolo. Cualquier ADMS
   propio que no mande `TimeZone` (y `Date` en GMT) va a sufrir esto con el
   primer equipo que llegue con otra zona de fábrica.
3. **Un síntoma, varias causas.** Ficha vacía = typo de turno + reloj
   corrido; sin separar las dos, cualquier arreglo parcial habría parecido
   "no funcionar".
4. **La configuración necesita guardarraíles.** Un formulario que acepta un
   bloque de 17 horas convierte un typo en un problema de producción.
5. **Los comandos de administración sirven.** `CHECK` resolvió en 10
   segundos lo que habría requerido ir a El Alto a reiniciar dos equipos.

## 5. Operación de ahora en más

- Si en **Equipos** aparece la etiqueta roja **"Reloj ±X"**: primero esperar
  un handshake (o encolar `CHECK`); si persiste, revisar la zona/hora en el
  menú del equipo. Si es un firmware 3.x, se puede fijar la hora con
  `SET OPTIONS DateTime=` (doc 14 § 10.1).
- Si una ficha sale con el segundo horario vacío y horas 0, revisar el turno
  (el editor ya no deja guardar bloques absurdos, pero los viejos pueden
  quedar).
- Comandos disponibles y su sintaxis por generación: doc 14 § 10.

## 6. Cronología

| Cuándo | Qué |
| --- | --- |
| 26/08 tarde | Se instalan los M2F de El Alto (reloj GMT-3 de fábrica) |
| 27/08 | Reporte: la ficha de Satélite no se llena. Diagnóstico pasos 1-4; se implementa la medición de reloj y la ficha compacta |
| 27/08 deploy | Producción mide +3600 en ambos M2F |
| 28/08 mañana | Investigación del protocolo → causa raíz en el handshake. Fix `TimeZone` + doc 14 § 10 |
| 28/08 11:52 | `CHECK` fuerza el handshake en los M2F |
| 28/08 11:56 | Satélite mide desfase 0 con una marca real. SenseFace nuevo (+55 min) se autocorrige |
| 28/08 | Validación de bloques de turno; este documento |
