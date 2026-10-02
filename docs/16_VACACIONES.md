# Vacaciones — reglas, cálculo y operación

> Módulo implementado en 2026-09-23 (ADR-022). Este documento es la
> referencia de negocio: qué dice la ley, cómo la aplica el sistema y qué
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

- Gestión *n* = [ingreso + (n−1) años, ingreso + n años). Un 29 de febrero cae
  en 28 los años no bisiestos.
- Un permiso pertenece a la gestión en la que **empieza** (para contar
  períodos y medias jornadas); su consumo descuenta del saldo global.
- `gestionesSinTomar`: cuántas gestiones enteras, contando desde la más
  reciente, siguen sin usarse. Con ≥ 2 → alerta `acumulacion`.
- Proporcional en curso = días de la escala ÷ 12 × meses cumplidos.

Implementación: `libs/domain/src/vacaciones/saldo.ts` (`calcularSaldoVacaciones`,
`previaSolicitud`), con tests en `saldo.test.ts`.

## 3. Datos

| Pieza | Dónde | Nota |
| --- | --- | --- |
| Fecha de ingreso | `empleado_ficha.fecha_ingreso` | La edita RRHH en la ficha o la importa desde Excel. Sin ella no hay saldo. |
| Tipo `a_cuenta_vacacion` | enum `TipoPermiso` | Con goce, descuenta saldo. Reemplaza el uso de «permiso con goce» para evitar descuentos. |
| Ajustes | tabla `vacacion_ajuste` | `dias` con signo: `tomada_previa` y `compensacion` restan; `saldo_inicial` y `correccion` suman. Cada uno con gestión (opcional), motivo y usuario. |
| Catálogo de cargos | tabla `ajuste`, clave `cargos` | Configuración → Cargos. La ficha (RRHH) y la plantilla de importación ofrecen la lista. |
| Reglas | tabla `ajuste`, clave `vacaciones` | `diasHabiles`, `permitirAdelanto`, `alertaGestiones`, `cruceAlCumplir`. Admin las cambia desde Vacaciones → Reglas. |

## 4. API

| Ruta | Quién | Qué |
| --- | --- | --- |
| `GET /vacaciones` | rrhh, admin | Tablero: una fila por persona activa (filtros `sucursalId`, `q`). |
| `GET /vacaciones/mias` | todos | Saldo y detalle del empleado vinculado. |
| `GET /vacaciones/:empleadoId` | rrhh, admin, o el propio | Gestiones, permisos que descontaron, ajustes. |
| `POST /vacaciones/:empleadoId/ajustes` | rrhh, admin | `{ gestion, dias (>0), tipo, motivo }`. |
| `GET /vacaciones/previa` | todos | Qué haría una solicitud: días hábiles, saldo después, período, avisos, bloqueos, solapamientos. |
| `GET /vacaciones/config` · `PUT` | rrhh/admin · admin | Reglas por empresa. |
| `GET /vacaciones/plantilla` | rrhh, admin | Excel con toda la gente activa para completar. |
| `POST /vacaciones/importar` | rrhh, admin | `{ base64, confirmar }`: vista previa y aplicación. Una celda vacía no borra. |

`POST /permisos` valida con `previa` cuando el tipo descuenta vacación: los
bloqueos rechazan la solicitud; los avisos quedan en auditoría
(`avisosVacacion`).

## 5. Pantallas

- **Permisos y vacaciones** (una entrada del menú, conmutador arriba):
  - `/permisos/vacaciones` — RRHH/admin: tablero con KPIs, tabla con alertas,
    Importar datos, Reglas (admin). Trabajador: «mis vacaciones».
  - `/permisos/vacaciones/:empleadoId` — detalle gestión por gestión y
    diálogo «Registrar ajuste» (elige gestión en la línea de tiempo).
  - `/permisos/nuevo?tipo=vacacion` — la solicitud muestra días hábiles, saldo
    resultante, período, avisos y frenos antes de enviar.

## 6. Operación

1. RRHH descarga la plantilla desde Vacaciones → Importar datos, la completa
   (cargo y fecha de ingreso) y la sube. Revisa la vista previa y confirma.
   Con el ERP conectado, lo que manda el ERP (cargo, fecha de ingreso) no se
   toma de la planilla. El género, el salario y el carnet ya no se importan:
   el reporte de brecha salarial se quitó (ADR-055) y esos datos, con el ERP,
   están solo allá.
2. Para quienes ya tomaron vacaciones antes del sistema: Vacaciones → persona
   → Registrar ajuste → «Días tomados antes del sistema», eligiendo la gestión.
3. Los «permisos con goce» que en realidad eran a cuenta de vacación se
   reclasifican con la corrección del permiso (ADR-020); el saldo se acomoda.
4. Con 2 gestiones sin tomar la tabla lo marca en rojo: hay que programar.

En desarrollo, un script local (`scripts/dev/seed-vacaciones.sql`, fuera del
repo por `.gitignore`) inventa fechas de ingreso de todo tipo, género, salario
y algunos movimientos para ver el módulo con números. **No se corre en
producción.**

## 7. Con el ERP

El saldo lo sigue calculando la app. Con la integración, el ERP lo refleja
(ADR-051 y ADR-056; guía en
[`25_GUIA_INTEGRACION_ERPNEXT.md`](25_GUIA_INTEGRACION_ERPNEXT.md)):
- **Cada vacación aprobada va como licencia de "Vacación"** (sección 5 de
  Integraciones).
- **El saldo va como una asignación de "Vacación" por persona** (sección 6),
  desde su fecha de ingreso, con lo ganado más los ajustes de esta pantalla.
  Las licencias la consumen, así el ERP muestra el mismo saldo.
- **Un ajuste o un aniversario nuevo** actualiza la asignación en los
  siguientes 10 minutos.
- **La fecha de ingreso viene del ERP:** si cambia allá, cambian lo ganado
  aquí y la asignación allá.
