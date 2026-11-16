# Motor de asistencia V2 — jornadas

> Evolución del motor de V1 (`MOTOR_CALCULO_ASISTENCIA.md`) que resuelve los
> 8 casos borde de su § 9. La idea de proximidad greedy **se conserva** (está
> probada en producción); lo que cambia es el modelo alrededor: de "4 slots
> por fecha de calendario" a "**N bloques por jornada operativa**".
>
> **Implementación:** `libs/domain/motor` en TypeScript puro (sin Nest, sin
> Prisma) con date-fns v4 + @date-fns/tz. Al reescribirlo en otro lenguaje,
> el seguro es el **fixture de regresión** (ADR-005): antes de la primera
> línea del motor se exporta de la DB real de V1 un JSON con
> (marcas + horarios + tolerancias + feriados → resultados que V1 calculó)
> y el motor V2 debe reproducirlo exacto en su modo "compatibilidad V1"
> (turno de 2 bloques). Los tests de § 9 corren sobre ese contrato.

---

## 1. Conceptos

| Concepto              | Definición                                                                                                                                                     |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Turno**             | Definición reutilizable: N bloques `[inicio, fin]` de presencia esperada. El almuerzo/descanso es el hueco entre bloques                                       |
| **Jornada operativa** | Instancia de un turno para un empleado en una **fecha operativa**. Puede cruzar medianoche                                                                     |
| **Fecha operativa**   | El día al que "pertenece" la jornada = fecha del inicio del primer bloque. Un nocturno 22:00→06:00 del lunes es jornada del lunes, aunque la salida sea martes |
| **Evento esperado**   | Cada borde de bloque: inicio de bloque = tipo `in`, fin = tipo `out`. Un turno de 2 bloques tiene 4 eventos (= los 4 slots de V1)                              |
| **Marca huérfana**    | Marca que no encaja en ninguna ventana de ningún evento — se lista en `detalle`, no se pierde en silencio                                                      |

V1 es el caso particular: turno de 2 bloques (`08:40–13:00`, `14:00–18:30`).
La migración de horarios V1 → turnos V2 es mecánica (doc 07).

## 2. Pipeline del cálculo

```
calcular_periodo(empleado, desde, hasta):
    para cada fecha en [desde..hasta]:
        turno = resolver_turno(empleado, fecha)          # horario/patrón vigente (doc 03 §5)
        jornada = construir_jornada(fecha, turno)        # eventos esperados en datetime local
    ventana_total = [min inicio − ventana, max fin + ventana]   # por jornada
    marcas = marcas del empleado en la unión de ventanas        # NO por fecha calendario
    para cada jornada:
        asignar_marcas(jornada, marcas)                  # § 3
        aplicar_reglas(jornada)                          # § 4: feriado, permiso, tolerancias
        calcular_metricas(jornada)                       # § 5
    resumen = agregar(jornadas)                          # § 6
```

Clave anti-nocturno-roto: las marcas se buscan por **ventana de la jornada**
(en `punch_local`), no por fecha. La salida de las 06:03 del martes cae dentro
de la ventana de la jornada del lunes y se asigna ahí. Una marca solo puede
asignarse a una jornada (las jornadas consecutivas se resuelven en orden y
consumen marcas).

## 3. Asignación de marcas (greedy + pista de status)

Igual que V1 con una mejora:

```
para cada marca (ascendente, aún libre):
    candidatos = eventos libres cuya ventana contiene la marca
    si no hay → huérfana
    score(evento) = |marca − esperado|
                    − BONUS si status coincide (0↔in, 1↔out)   # BONUS ≈ 15 min
    asignar al evento de menor score
```

- **Ventanas** por tipo de evento: entrada/salida de jornada 180 min,
  bordes de descanso 90 min (defaults de `regla_tolerancia`, doc 03 §6).
- El `status` del equipo es **pista, no verdad** (los empleados se equivocan
  de tecla): solo desempata/inclina, nunca descarta por sí solo.
- **Marca única ambigua** (caso § 9 de V1): con 1 marca a las 13:40 y turno
  08:40–18:30, la proximidad sola la mandaría a salida_almuerzo; si su
  `status=0` (in), el bonus la inclina a entrada_almuerzo. Mejor que V1 sin
  romper el caso general.
- Empates exactos: gana el evento más temprano (determinista, testeable).
- **Primera marca = entrada (v3, ADR-115):** si después del reparto la entrada de la
  jornada quedó sin marca, la primera marca del día pasa a ser la entrada (aunque esté
  fuera de su ventana) y las demás se reparten de nuevo. No aplica si esa marca es de la
  hora de salida o posterior. Se prende por fecha (`ajuste` `motor.entradaTardiaDesde`):
  lo anterior no cambia.

## 4. Reglas del día (orden de aplicación)

```
1. feriado(fecha_operativa)            → laborable=False, flag feriado
2. permiso aprobado cubre la fecha     → laborable=False, flag permiso (no falta)
   · salvo medio día con su mitad o permiso por horas (ADR-096): sigue laborable
     y se espera solo lo que no cubre (ver abajo)
3. turno is None (día de descanso)     → laborable=False
4. resto                               → laborable=True
```

**Permiso que cubre parte del día (ADR-096, `permiso-parcial.ts`).** La
ventana del permiso (medio día: la mañana es el primer bloque y la tarde, del
segundo al final; con un bloque, su mitad; o las horas pedidas) recorta los
bloques del turno antes de armar los eventos (`eventosConPermiso`):
- un bloque entero dentro de la ventana no se espera;
- si la ventana toma el comienzo de un bloque, la entrada se espera al final de
  la ventana; si toma el final, la salida al comienzo; esa entrada o salida
  busca su marca también hasta la hora de siempre (ventana más ancha), salvo
  que el bloque haya salido entero;
- si cae en medio de un bloque, el bloque se parte y el hueco es
  `salida_permiso` / `entrada_permiso`: toman las marcas de la salida y el
  regreso, salir antes o volver tarde suma como en el almuerzo, y el hueco se
  resta de las horas trabajadas aunque no se marque.
Las marcas del día se juntan con la ventana del horario entero, y las horas
extra (`extrasHoras`, `extrasSalidaHoras`) se miden contra el horario entero
(`eventosSinPermiso`).

Trabajó en día no laborable → las horas cuentan como extras
(`extras_festivo` si feriado, con su `recargo`).

## 5. Métricas por jornada

Idéntica filosofía V1 (`floor`, no round; `max(0, ...)`; tolerancia resta):

| Métrica               | Cálculo                                                                                 |
| --------------------- | --------------------------------------------------------------------------------------- |
| `retraso_min`         | primera entrada de jornada vs esperado, − tolerancia entrada                            |
| `salida_temprano_min` | última salida vs esperado, − tolerancia                                                 |
| `almuerzo_exceso_min` | por cada descanso: (regreso tarde + salida temprana al descanso), − tolerancia almuerzo |
| `horas_trabajadas`    | Σ (out − in) de cada bloque con ambas marcas                                            |
| `horas_esperadas`     | Σ duración de bloques del turno                                                         |
| `extras_horas`        | max(0, trabajadas − esperadas) en laborable; todo lo trabajado en no laborable          |
| `revisar`             | laborable ∧ hay marcas ∧ no se asignó ninguna entrada de jornada                        |

Reglas heredadas que NO se cambian (decisiones ya peleadas en V1):

- `floor` en minutos: los segundos parciales no cuentan como minuto.
- Sin entrada o sin salida de un bloque → ese bloque aporta 0 horas (no se
  inventa nada); el flag REVISAR o la edición manual lo resuelven.
- Las marcas del biométrico jamás se modifican; las manuales llevan motivo y
  auditoría obligatorios.

## 6. Agregados del periodo

Como V1 (`§ 8`) más los nuevos:

- `faltas = días laborables sin entrada y sin permiso` ← el permiso ya no
  cuenta como falta (gap #1 de RRHH en V1).
- `permisos_dias` desglosado por tipo (vacación, licencia...).
- `extras_laborables` / `extras_festivos` (con recargo del feriado).
- `dias_revisar` para el badge en el reporte.

## 7. Reloj desfasado del equipo (caso § 9 de V1)

En cada push: `offset = recibida_utc − punch_time_utc` de la marca más
reciente en tiempo real (`Realtime=1` ⇒ deberían diferir segundos). Promedio
móvil → `dispositivo.clock_offset_s`.

- `|offset| > umbral (2 min)` → alerta en `/sincronizar` + notificación
  (fase 3) para corregir el reloj del equipo.
- El motor **no** auto-corrige marcas (adulterar evidencia); solo alerta.
  Comando ADMS de sincronizar hora, si el firmware lo soporta, como acción
  manual.

## 8. Versionado y recálculo

- `MOTOR_VERSION` es una constante del módulo; cada jornada materializada
  guarda con qué versión se calculó (doc 03 §10).
- Cambia una regla → bump de versión → recálculo lazy (o batch por CLI).
- El motor es una función pura: mismos insumos, mismo resultado, siempre.
- **v3 (2026-11-15):** primera marca = entrada (ADR-115) y personal de confianza
  (`exento`, ADR-116). Las dos son insumos (`reglas.primeraMarcaEsEntrada`, `exento`): con
  ellos apagados el resultado es el de la v2.

## 9. Matriz de tests del motor (mínimo antes de UI)

| Caso                                                 | Esperado                                                          |
| ---------------------------------------------------- | ----------------------------------------------------------------- |
| Día normal 4 marcas                                  | idéntico a V1 (fixture de regresión con casos reales)             |
| 2 marcas (08:43, 18:25)                              | entrada + salida, no salida_almuerzo (greedy V1)                  |
| Marca única 13:40 con status=0                       | entrada_almuerzo (pista status)                                   |
| Nocturno 22:00→06:00, marcas 21:55 y 06:03           | 1 jornada del lunes, 8.13h, sin falta el martes                   |
| Nocturno: falta la salida                            | bloque aporta 0h + REVISAR                                        |
| Doble turno (2 bloques mañana/noche)                 | 8 eventos, asignación correcta                                    |
| Rotativo 6x2 con ancla                               | turno correcto en cada fecha del ciclo                            |
| Feriado trabajado con recargo 2.0                    | extras_festivos × 2 en el resumen                                 |
| Vacación aprobada                                    | no falta, no retraso, cuenta permisos_dias                        |
| Permiso medio día (con su mitad, ADR-096)            | media jornada esperada: la otra mitad cuenta como siempre        |
| Permiso por horas al comienzo, al final o en medio   | entrada o salida movidas, o el hueco del permiso (ADR-096)        |
| Marca duplicada / resync completo                    | idempotente (UNIQUE)                                              |
| Marcas huérfanas                                     | listadas en detalle, no asignadas                                 |
| Cambio de horario a mitad de periodo                 | cada fecha usa su vigencia                                        |
| Dos equipos con horarios propios distintos (ADR-013) | cada empleado se evalúa con el horario de su dispositivo habitual |
| Tolerancia especial por rango de fechas              | override aplicado solo en el rango                                |
| `08:45:35`, tol 5, entrada 08:40                     | retraso 0 (floor, regresión V1)                                   |
