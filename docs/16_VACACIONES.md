# Vacaciones — reglas, cálculo y operación

> Módulo implementado en 2026-09-23 (ADR-022) y llevado al formato del
> kardex de RRHH en 2026-10-05 (ADR-060): gestión por gestión, documento de
> autorización, vacaciones colectivas y kardex para firmar. Este documento es
> la referencia de negocio: qué dice la ley, cómo la aplica el sistema y qué
> tiene que hacer RRHH.

## 1. Base legal (Bolivia)

| Regla | Norma | Cómo lo aplica el sistema |
| --- | --- | --- |
| El derecho nace al cumplir un año continuo de servicio | LGT art. 44 (mod. DS 3150, 1952) | Cada aniversario de la **fecha de ingreso** cierra una «gestión» y acredita días. Antes del primer aniversario el saldo es 0 (salvo adelanto). |
| Escala: 1–5 años 15 días hábiles; 5–10, 20; 10 o más, 30 | LGT art. 44; DS 3150 | Al cerrar cada gestión se mira la antigüedad en ese momento. La gestión que cierra justo al cumplir 5 (o 10) años ya acredita el tramo nuevo (`cruceAlCumplir`, configurable). |
| Se pagan al 100 % del salario | LGT art. 44 | Vacación = permiso con goce: no cuenta falta ni descuenta en la ficha. |
| No se compensan en dinero salvo al terminar la relación laboral | DS 224 art. 33 (mod. DS 4709) | El sistema no paga días. Muestra el proporcional de la gestión en curso (duodécimas) como dato informativo para la liquidación. |
| Acumulación permitida sin acuerdo escrito | DS 4709 art. 2 | El saldo no caduca. Alerta a RRHH con 2 gestiones enteras sin tomar (umbral configurable). |
| Fraccionamiento: hasta 3 períodos por gestión | DS 4709 art. 2 | La solicitud cuenta los períodos de la gestión; al cuarto avisa (no frena). Todo permiso termina en RRHH, que lo autoriza expresamente. |
| Medias jornadas: máximo 5 días por gestión | DS 4709 art. 2 | El medio día descuenta 0,5; al superar 5 días acumulados en medias jornadas la solicitud se frena. |
| El empleador organiza el calendario | DS 224 art. 33 | La solicitud avisa si alguien más del área está de vacación en esas fechas (rol de vacaciones: fase posterior). |
| «Día hábil» | La ley no lo define | **Los días que la persona debía trabajar según su horario, sin feriados** (mismo `turnoDelDia` del reporte). Alternativa configurable: lunes a viernes fijo. |

Fuentes: DS 4709 (Lexivox / Gaceta Oficial), Ley General del Trabajo (texto
OEA), DS 224 reglamentario.

## 2. El cálculo

```
saldo(hoy) =
    Σ días de la escala por cada gestión cerrada     (15 / 20 / 30 según antigüedad al cerrar)
  − Σ días hábiles de permisos aprobados             (tipo vacacion o a_cuenta_vacacion; medio día = 0,5)
  ± Σ ajustes de RRHH                                (con signo, con motivo, auditados)
```

- **Gestión *n*:** de la fecha de ingreso más (n − 1) años al día anterior
  del aniversario. Si entró el 03/03/2025, la gestión 1 va del 03/03/2025 al
  02/03/2026, y los 15 días se ganan el 03/03/2026. Un 29 de febrero cae en
  28 los años no bisiestos.
- **Los días que gana al cumplir una gestión** los usa en la siguiente, y
  puede pedirlos por partes.
- **Un permiso pertenece a la gestión en la que empieza:** ahí se cuentan los
  períodos y las medias jornadas. Las vacaciones colectivas no cuentan como
  período del trabajador.
- **`gestionesSinTomar`:** cuántas gestiones enteras, contando desde la más
  reciente, siguen sin usarse. Con 2 o más, alerta `acumulacion`.
- **Duodécimas de la gestión en curso** = días de la escala ÷ 12 × (meses
  cumplidos + días sueltos ÷ 30). Del 01/03 al 28/09 son 6 meses y 27 días:
  15 ÷ 12 × 6,9 = 8,63.
- **Lo que se muestra en grande** es el saldo sin duodécimas (`saldo`, ADR-106), lo
  mismo que miran las reglas de la solicitud, con la cuenta del ERP: **Días activos**
  (lo ganado en las gestiones cumplidas) − **Gozados** = **Saldo**; **Total días**
  (`totalDias`) es lo que queda de los activos y **Prestados o anticipo** (`adelanto`)
  lo tomado de más, que se descuenta solo al activarse la gestión siguiente. Con 30
  activos y 32 gozados: Total días 0, Prestados 2, Saldo −2. Aparte van las
  **Duodécimas del año en curso (no activas)**. La suma `saldo + duodécimas`
  (`saldoConDuodecimas`) queda para el kardex y el acta, con cada parte por separado.
  El préstamo y el período 4 los autoriza RR.HH. al confirmar la solicitud.

### El kardex gestión por gestión (ADR-060)

Como el resumen que RRHH arma en papel (`libroVacaciones`, en
`libs/domain/src/vacaciones/libro.ts`):

| Columna | Qué es |
| --- | --- |
| Gestión | De la fecha de ingreso al día anterior al aniversario |
| Antigüedad | Años al cumplirla |
| Saldo anterior | Lo que quedó de la fila anterior |
| Días generados | 15 / 20 / 30 al cumplirla; en la gestión en curso, las duodécimas a hoy |
| Ajustes | Solo si hay: saldo inicial, correcciones, pagados al retiro |
| Total disponible | Saldo anterior + generados (+ ajustes) |
| Días gozados | Las vacaciones que empiezan en esa gestión y los días registrados sin fecha en ella |
| Saldo | Total disponible − gozados; pasa a la fila siguiente |

El último saldo es el saldo con duodécimas.

**Al pedir (ADR-063):**
- **Anticipación:** las vacaciones se piden con 3 días hábiles de
  anticipación, configurable en Reglas. Antes de ese día, la previa bloquea y
  el calendario deja los días tachados.
  - Los días hábiles salen del horario de la persona.
  - No corre para RR.HH. que registra por otra persona, ni al calificar o
    corregir.
- **Pendientes:** las vacaciones pedidas y todavía sin aprobar cuentan en el
  saldo de la previa (`enTramite`).
- **"A cuenta de vacación"** ya no lo pide la persona: lo elige RR.HH. al
  calificar un permiso, con la previa del saldo.

Implementación: `libs/domain/src/vacaciones/saldo.ts` (`calcularSaldoVacaciones`,
`previaSolicitud`), con tests en `saldo.test.ts`.

## 3. Datos

| Pieza | Dónde | Nota |
| --- | --- | --- |
| Fecha de ingreso | `empleado_ficha.fecha_ingreso` | La edita RRHH en la ficha o la importa desde Excel. Sin ella no hay saldo. |
| Tipo `a_cuenta_vacacion` | enum `TipoPermiso` | Con goce, descuenta saldo. Reemplaza el uso de «permiso con goce» para evitar descuentos. |
| Ajustes (registros sin fecha) | tabla `vacacion_ajuste` | `dias` con signo: `tomada_previa` y `compensacion` restan; `saldo_inicial` y `correccion` suman. Cada uno con gestión (opcional), motivo, documento y usuario. |
| Vacaciones registradas por RRHH | tabla `permiso` | Un permiso de vacación aprobado (alta directa) con `documento` (`formulario`, `cronica`, `otro`) y `documento_detalle` (número o fecha). |
| Vacaciones colectivas | tabla `vacacion_colectiva` | Fechas, medio día, motivo, comunicado y sucursales (vacío = toda la empresa). Cada persona que entra recibe un permiso aprobado con `colectiva_id`. |
| Catálogo de cargos | tabla `ajuste`, clave `cargos` | Configuración → Cargos. La ficha (RRHH) y la plantilla de importación ofrecen la lista. |
| Reglas | tabla `ajuste`, clave `vacaciones` | `diasHabiles`, `permitirAdelanto`, `alertaGestiones`, `cruceAlCumplir`. Admin las cambia desde Vacaciones → Reglas. |

## 4. API

| Ruta | Quién | Qué |
| --- | --- | --- |
| `GET /vacaciones` | rrhh, admin | Tablero: una fila por persona activa (filtros `sucursalId`, `q`). |
| `GET /vacaciones/mias` | todos | Saldo y detalle del empleado vinculado. |
| `GET /vacaciones/:empleadoId` | rrhh, admin, o el propio | Gestiones, permisos que descontaron, ajustes. |
| `POST /vacaciones/:empleadoId/ajustes` | rrhh, admin | `{ gestion, dias (>0), tipo, motivo, documento }`. |
| `GET /vacaciones/colectivas` | rrhh, admin | Las vacaciones colectivas registradas. |
| `POST /vacaciones/colectivas/previa` | rrhh, admin | `{ desde, hasta, medioDia, motivo, comunicado, sucursalIds }`: quién entra, cuántos días a cada uno y quién queda fuera, sin guardar. |
| `POST /vacaciones/colectivas` | rrhh, admin | La registra: un permiso aprobado por persona que entra. |
| `POST /vacaciones/colectivas/:id/anular` | rrhh, admin | Anula sus permisos; a cada uno le vuelven los días. |
| `GET /vacaciones/previa` | todos | Qué haría una solicitud: días hábiles, saldo después, período, avisos, bloqueos, solapamientos. |
| `GET /vacaciones/config` · `PUT` | rrhh/admin · admin | Reglas por empresa. |
| `GET /vacaciones/plantilla` | rrhh, admin | Excel con toda la gente activa para completar. |
| `POST /vacaciones/importar` | rrhh, admin | `{ base64, confirmar }`: vista previa y aplicación. Una celda vacía no borra. |

- **`POST /permisos`** valida con `previa` cuando el tipo descuenta vacación:
  - los bloqueos rechazan la solicitud;
  - los avisos quedan en auditoría (`avisosVacacion`).
- **Una alta directa de RRHH** (un registro) acepta `documento` y
  `documentoDetalle`, y el saldo no la frena: solo se rechaza si no tiene
  días hábiles.
- **`GET /vacaciones/:empleadoId`** trae:
  - `libro` (el kardex gestión por gestión);
  - por cada vacación: su gestión, la fecha de reincorporación y el
    documento.

## 5. Pantallas

Todas con el diseño de Permisos v2, a todo el ancho (ADR-060).

- **`/permisos/vacaciones`:**
  - **RRHH y admin:** el tablero, con el saldo de cada persona (con
    duodécimas), lo que puede pedir ya, el próximo aniversario y las
    alertas. Arriba: Vacaciones colectivas, Importar datos y Reglas (admin);
  - **el trabajador:** «mis vacaciones», su propio kardex.
- **`/permisos/vacaciones/:empleadoId`:**
  - el saldo;
  - la tabla gestión por gestión;
  - el detalle de vacaciones (gestión, inicio, finalización, reincorporación,
    días hábiles y documento);
  - para RRHH: "Registrar vacación", "Registrar sin fechas" y "Kardex para
    firmar".
- **`/permisos/vacaciones/:empleadoId/kardex`:** la hoja para imprimir y
  firmar. Tiene los datos del colaborador, el resumen, el detalle y la
  regularización del saldo.
- **`/permisos/vacaciones/colectivas`:**
  - la nueva: los días con dos toques en el calendario (como la Nueva
    solicitud, con fines de semana y feriados en gris), motivo, comunicado y
    para quién, con la vista previa de quién entra;
  - la lista de las registradas, con "Anular".
- **`/permisos/nuevo?tipo=vacacion`:**
  - la solicitud muestra días hábiles, saldo resultante, período, avisos y
    frenos antes de enviar;
  - si RRHH la registra para otra persona, es "Registrar vacación": pide el
    documento de autorización y queda aprobada.
- **En Permisos** (lista y detalle), las vacaciones se cuentan en días
  hábiles, como en el kardex.

## 6. Operación

1. RRHH descarga la plantilla desde Vacaciones → Importar datos, la completa
   (cargo y fecha de ingreso) y la sube. Revisa la vista previa y confirma.
   Con el ERP conectado, lo que manda el ERP (cargo, fecha de ingreso) no se
   toma de la planilla. El género, el salario y el carnet ya no se importan:
   el reporte de brecha salarial se quitó (ADR-055) y esos datos, con el ERP,
   están solo allá.
2. **Para quienes ya tomaron vacaciones antes del sistema** (Vacaciones →
   persona):
   - **con fechas:** "Registrar vacación", con el documento (formulario,
     crónica laboral u otro). Cuenta los días hábiles y la reincorporación
     solo;
   - **sin fechas** ("según crónica laboral"): "Registrar sin fechas",
     eligiendo la gestión y el documento.
   - **Antes de cargar un kardex en papel,** hay que revisar los días hábiles
     de cada fila: la app los cuenta con el horario y los feriados, y puede
     salir distinto.
3. **Vacaciones colectivas** (fin de año, puentes): Vacaciones → Vacaciones
   colectivas. Mirar quién entra, registrar. Si fue un error, "Anular".
4. **Para que el colaborador firme su saldo:** persona → "Kardex para
   firmar" → Imprimir.
5. Los «permisos con goce» que en realidad eran a cuenta de vacación se
   reclasifican con la corrección del permiso (ADR-020); el saldo se acomoda.
6. Con 2 gestiones sin tomar la tabla lo marca en rojo: hay que programar.

En desarrollo, un script local (`scripts/dev/seed-vacaciones.sql`, fuera del
repo por `.gitignore`) inventa fechas de ingreso de todo tipo, género, salario
y algunos movimientos para ver el módulo con números. **No se corre en
producción.**

## 7. Con el ERP

El saldo lo sigue calculando la app. Con la integración, el ERP lo refleja
(ADR-051 y ADR-056; guía en
[`25_GUIA_INTEGRACION_ERPNEXT.md`](25_GUIA_INTEGRACION_ERPNEXT.md)):
- **Cada vacación aprobada va como licencia de "Vacación"** (sección 5, "Permisos y vacaciones", de
  Integraciones). También las que registra RRHH y las colectivas (una por
  persona). La descripción dice el documento ("Comunicado de vacaciones
  colectivas: Comunicado 015/2025"), y el ERP cuenta los mismos días hábiles
  que la app.
- **Anular una colectiva** anula sus licencias en el ERP.
- **El saldo va como una asignación de "Vacación" por persona** (sección 5, "Saldos de vacaciones"),
  desde su fecha de ingreso, con lo ganado más los ajustes de esta pantalla.
  Las licencias la consumen, así el ERP muestra el mismo saldo.
- **Un ajuste o un aniversario nuevo** actualiza la asignación en los
  siguientes 10 minutos.
- **La fecha de ingreso viene del ERP:** si cambia allá, cambian lo ganado
  aquí y la asignación allá.
