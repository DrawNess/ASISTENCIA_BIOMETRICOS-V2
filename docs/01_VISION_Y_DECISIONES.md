# Visión y decisiones de stack (ADRs)

> Qué queremos lograr con V2 y qué tecnología se eligió para cada capa,
> con la justificación registrada para no re-discutirla en 6 meses.

---

## 1. Objetivos de V2

1. **Paridad con V1** — todo lo que hoy funciona (receptor ADMS, reportes,
   Excel, marcas manuales, multi-sucursal) debe funcionar igual o mejor.
2. **Roles reales** — `trabajador`, `jefe_area`, `rrhh`, `admin`, con login
   por **email corporativo** y visibilidad de retrasos según el rol.
3. **Sistema de permisos con flujo** — el trabajador solicita, el jefe de
   área aprueba, RRHH da el visto final. Todo auditado y descontando faltas.
4. **Motor de asistencia completo** — turnos nocturnos, dobles turnos,
   rotativos, feriado trabajado, horas extra (casos borde de
   `MOTOR_CALCULO_ASISTENCIA.md § 9`).
5. **Producto vendible** — multi-tenant en el schema desde el día 1,
   white-label preparado, Docker de instalación trivial. La escalabilidad la
   da la arquitectura (Postgres + servicios stateless), no el lenguaje.
6. **Diseño evolucionado** — identidad Gemmatex reconocible, pero layout
   renovado, configuración en modales y dashboard por rol.
7. **Operable** — logs estructurados, monitoreo de equipos offline,
   notificaciones, backups, tests que permitan tocar el receptor sin miedo.

## 2. No-objetivos (por ahora)

- App móvil (fase comercial; la API REST queda lista para cuando toque).
- Almacenar templates biométricos (huellas/caras) — viven en el equipo.
- Cambiar de protocolo: ADMS push se queda (`MEJORAS_Y_ROADMAP.md § 2`).
- SSO (Google/Microsoft) — el login es email + contraseña; SSO podrá
  agregarse por empresa en la fase comercial si un cliente lo exige.

---

## 3. Stack elegido

**TypeScript de punta a punta.** Decidido junto al usuario (2026-08-16):
alinea con el ecosistema existente (VPS con apps Node, frontend Angular en
`Single_Sign_On-FRONTEND`) y NestJS comparte arquitectura mental con Angular
(módulos, DI, decoradores): un solo patrón en todo el sistema.

| Capa           | Tecnología                                                                                            | Notas                                                                                                                                                                |
| -------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend       | **Angular 20**                                                                                        | Standalone components + signals, rutas lazy por feature, guards por rol                                                                                              |
| Estilos        | **Tailwind 4** + tokens Gemmatex (`@theme`)                                                           | Los tokens pintan tanto los componentes de librería como los propios                                                                                                 |
| Componentes UI | **PrimeNG en modo Tailwind** (plugin oficial `tailwindcss-primeui`)                                   | Tabla avanzada, DatePicker, Dialog/Modal, Toast, Stepper, Tabs — ya hechos y tematizados con los tokens Gemmatex. Propios solo los de marca (shell, login, planilla) |
| Gráficos       | **Chart.js** (componente Chart de PrimeNG)                                                            | Tendencias de retrasos/asistencia en dashboards. Mismo ecosistema, cero integración extra                                                                            |
| API            | **NestJS** (adapter Fastify)                                                                          | Módulos por dominio, REST `/api/v1`                                                                                                                                  |
| Receptor ADMS  | **NestJS app separada**                                                                               | Mismo monorepo y libs; deploy independiente de la web                                                                                                                |
| ORM            | **Prisma** + Prisma Migrate                                                                           | Schema tipado único compartido por api y receptor                                                                                                                    |
| DB             | **PostgreSQL 16**                                                                                     | Multi-tenant, `citext`, timestamptz                                                                                                                                  |
| Validación     | **Zod** (`nestjs-zod`)                                                                                | Schemas compartidos en `libs/shared` — el DTO del form Angular y el del endpoint son el mismo tipo                                                                   |
| Auth           | **email + contraseña** · argon2id · sesión server-side (cookie httpOnly)                              | CSRF con el soporte XSRF nativo de Angular HttpClient                                                                                                                |
| Fechas/TZ      | **date-fns v4 + @date-fns/tz**                                                                        | El motor calcula en hora local de la sucursal                                                                                                                        |
| Email          | **@nestjs-modules/mailer** (Nodemailer) + plantillas                                                  | Detrás del outbox propio en Postgres; WhatsApp por API de proveedor en fase 4                                                                                        |
| Excel          | **exceljs**                                                                                           | Reemplaza openpyxl                                                                                                                                                   |
| Logs           | **pino** (JSON)                                                                                       | Correlación por SN/tenant/request                                                                                                                                    |
| Tests          | **Vitest** (unit) + Supertest (api) + **Testcontainers** (PG efímero) + Playwright (e2e web, después) | El motor y los parsers: 100% cobertura                                                                                                                               |
| Monorepo       | **pnpm workspaces**                                                                                   | `apps/web`, `apps/api`, `apps/receptor`, `libs/*`. Nx solo si algún día hace falta caché de builds                                                                   |
| Deploy         | **Docker Compose + Caddy**                                                                            | Desde el día 1, perfiles dev/prod                                                                                                                                    |

### Por qué NO otras opciones

- **Seguir en Python/FastAPI** — era la opción de menor riesgo técnico
  (motor y parsers ya probados), pero perdía contra el criterio decisivo:
  el ecosistema que el equipo va a mantener 5 años es Node/Angular. El
  riesgo de reimplementar se mitiga con fixtures de regresión (ADR-005).
- **Next.js/React** — dos frameworks de UI nuevos a la vez y reportes
  imprimibles a rehacer con menos control. Angular ya es conocido en casa.
- **Componentes 100% propios** — fue la primera decisión, revisada el
  mismo día por el usuario: _"prioriza librerías ya hechas para tablas,
  gráficos y notificaciones"_. Correcto: construir DataTable/DatePicker a
  mano era el mayor costo oculto del plan. Queda PrimeNG en modo Tailwind
  (unstyled + `tailwindcss-primeui`) pintado con los tokens Gemmatex —
  librería hecha, look propio. Angular Material se descartó por look
  Material difícil de alejar de "app de Google".
- **AG Grid** — más potente que la tabla de PrimeNG, pero pesado y de
  licencia cara en su tier completo. La PrimeNG Table (orden, filtros,
  paginación, virtual scroll, export) cubre reportes de sobra. Se
  reevalúa solo si algún cliente exige grids de decenas de miles de filas.
- **Novu u otra plataforma de notificaciones** — es una pieza más que
  operar e instalar donde el cliente. El outbox en Postgres + Nodemailer
  (email) + PrimeNG Toast/campana (in-app) cubren el caso con librerías
  hechas pero sin servicios extra.
- **TypeORM / Sequelize** — Prisma da tipos generados, migrations
  declarativas y mejor DX. Es el estándar actual del ecosistema Nest.
- **JWT para la web** — sesiones server-side revocables (tabla `sesion`).
  JWT queda para la API pública/móvil en fase comercial si hace falta.
- **Colas externas (Redis/BullMQ/Kafka)** — la cola de comandos ADMS vive
  en Postgres (lección v1.7 de V1). Notificaciones: patrón outbox + worker
  en el receptor. Menos piezas que operar y que instalar donde el cliente.

---

## 4. ADRs (decisiones registradas)

### ADR-001 · Postgres desde el día 1

V2 nace multi-tenant y en Docker. Dev y prod usan el mismo Postgres 16
(compose). No hay modo SQLite: dev = prod.

### ADR-002 · Modelo de sucursales real (adiós `LLJ-5`)

`sucursal` es entidad; `dispositivo` pertenece a una sucursal; `empleado` es
único por `(empresa, sucursal, pin)`. La marca guarda el `pin_raw` del equipo
y se resuelve por dispositivo→sucursal. Sin prefijos.

### ADR-003 · Receptor y web separados, un solo monorepo

`apps/receptor` (NestJS mínimo, solo `/iclock/*` + workers) y `apps/api` +
`apps/web` se despliegan por separado. Un deploy de la web jamás corta la
ingesta. Comparten `libs/domain`, `libs/db` (Prisma) y `libs/shared`.

### ADR-004 · Todo estado en Postgres, nada en memoria

Cola de comandos, sesiones, outbox de notificaciones, flags — todo en tablas
(lección v1.7 de V1). La memoria del proceso es solo caché descartable.

### ADR-005 · Motor de dominio puro con fixture de regresión contra V1

`libs/domain` no importa Nest ni Prisma: funciones puras TS. **Antes** de
escribir el motor se exporta de la DB real de V1 un fixture
(marcas + horarios + tolerancias → resultados que V1 calculó) y el motor V2
debe reproducirlo exacto. Ese fixture es el seguro contra el riesgo #1 del
cambio de lenguaje. Cada resultado lleva `motorVersion`.

### ADR-006 · Multi-tenant en el schema, single-tenant en la operación

Toda tabla de negocio lleva `empresaId` desde la migration 001 (fase 1: una
empresa seed). El aislamiento se aplica en un guard/interceptor de Nest que
inyecta el tenant en cada query. Licencias y alta de empresas: fase comercial.

### ADR-007 · Tiempos: `timestamptz` UTC + zona horaria por sucursal

El equipo manda hora local → se convierte con la TZ de su sucursal (default
`America/La_Paz`). Se guarda UTC + copia local para el motor. Habilita otras
zonas y detectar relojes desfasados.

### ADR-008 · Cola de comandos con ciclo de vida completo

`pendiente → entregado → ack_ok / ack_error / expirado`, procesando el
`POST /iclock/devicecmd` (ignorado en V1). Reintentos controlados y fin del
spam de autodiscovery (trampa § 9.8 de `PARA_V2_DESDE_CERO.md`).

### ADR-009 · Identidad: usuario (login) ≠ empleado (marca)

`usuario` es quien entra a la web con email corporativo; `empleado` es quien
marca en el biométrico. Un trabajador tiene ambos, vinculados por
`usuario.empleadoId`. RRHH/admin pueden ser solo usuario. Un empleado sin
cuenta web sigue funcionando (no todos los operarios tendrán login el día 1).

### ADR-010 · Permisos con flujo de dos etapas

Estados: `solicitado → aprobado_jefe → aprobado` (o `rechazado` en cualquier
etapa, `cancelado` por el solicitante). Reglas: si el solicitante es jefe de
área, salta directo a RRHH; RRHH puede registrar permisos ya aprobados
(alta directa, caso V1); todo movimiento queda en `auditoria` y notifica al
siguiente aprobador. El motor descuenta faltas solo con estado `aprobado`.

### ADR-011 · Configuración en modales

Turnos, tolerancias, feriados, áreas, usuarios, dispositivos: tablas con
CRUD en **modales** (decisión del usuario), no páginas de formulario
separadas. Base: `Dialog` de PrimeNG envuelto en un wrapper propio
(`libs/ui`) que fija tamaños, animación y estilo Gemmatex una sola vez.
Excepción: el editor de turnos con N bloques puede abrir a pantalla completa
si el contenido no cabe cómodo en modal.

### ADR-012 · Librerías hechas antes que componentes propios

Regla general (pedida por el usuario): si existe una librería madura para el
problema, se usa y se tematiza — no se reinventa. Aplica a componentes UI
(PrimeNG), gráficos (Chart.js), email (Nodemailer), Excel (exceljs),
validación (Zod), logs (pino). Componentes propios SOLO para lo que es
identidad de marca o dominio nuestro: shell, login split-screen, planilla
imprimible, timeline de jornada, calendario de asistencia.

### ADR-013 · Cada biométrico puede tener su propio horario

Un dispositivo puede declarar un `horario_semanal` propio (ej. Llojeta abre
09:00, la oficina 08:40). Resolución del horario esperado de un empleado,
de más específico a más general:

```
1. empleado_horario vigente (asignación personal o patrón rotativo)
2. horario del dispositivo habitual del empleado (donde marca)
3. horario default de su sucursal
4. horario default de la empresa
```

El `dispositivo_habitual` del empleado se fija automáticamente al
descubrirlo (primer equipo donde marca) y es editable por RRHH. Así "poner
horario al equipo" alcanza para que toda esa sucursal quede bien, sin tocar
empleado por empleado.

### ADR-014 · Un solo receptor para las tres generaciones del protocolo push

**Tomada e implementada (2026-08-26/27).** ZKTeco tiene tres generaciones
conviviendo: push clásico (tablas ATTLOG/OPERLOG), 2.4.1 (anuncia `pushver`
pero usa sintaxis clásica — la 3.x le da `Return=-1004`) y PUSH 3.x
(`registry` + `RegistryCode`, marcas por `rtlog`, consultas
`tablename=`/`querydata`). El receptor detecta la generación por la **versión
mayor** del `pushver`/registry (no por su presencia) y elige la sintaxis de
comandos por equipo. Alternativa descartada: exigir una generación única de
hardware — mata el negocio (el cliente trae lo que tiene).

### ADR-015 · Nunca un 404 silencioso: capturar y loguear lo desconocido

**Tomada e implementada.** Toda ruta `/iclock/*` o tabla no reconocida
responde `OK` y queda logueada con método, URL y preview del body; la
respuesta del comando `INFO` (que viaja en el body del `devicecmd`) se
persiste. Razón: cada firmware nuevo trae sorpresas, y la evidencia en logs
convirtió en horas lo que en V1 eran semanas de adivinanza (así se
resolvieron SenseFace 2A y M2F PRO-UD). Costo asumido: responder `OK` a datos
que aún no parseamos puede hacer que el equipo los dé por entregados — se
mitiga porque todo queda re-consultable (`DATA QUERY`) y logueado.

### ADR-016 · El servidor conoce el perfil biométrico de cada equipo

**Tomada e implementada.** `dispositivo.info` guarda lo que el equipo declara
(registry/OPTIONS/INFO): modelo, firmware, `PushVersion`, `FPVersion`,
`FaceVersion`, `MultiBioVersion`, `MultiBioPhotoSupport`, capacidades. Es la
fuente de verdad para decidir sintaxis de comandos y, en el plan de
replicación, qué puede sincronizarse con qué. Las fichas técnicas del
fabricante mienten por región/lote; el equipo real no (doc 12).

### ADR-017 · La cara es la biometría que viaja; la huella es local

**Tomada (diseño, pendiente de implementación — doc 13).** Las plantillas ZK
solo son legibles por su misma versión de algoritmo y no hay conversión
(doc 12 § 1). Para huella no existe puente entre versiones (v10 ↔ v13). Para
cara de luz visible sí: la **BioPhoto** — el servidor distribuye la foto de
enrolamiento y cada equipo genera su plantilla local con su propio algoritmo
(`DATA UPDATE BIOPHOTO … PostBackTmpFlag=1`, que además devuelve la plantilla
generada). Es el mecanismo oficial de ZKTeco (su FAQ lo recomienda; BioTime
lo usa). Consecuencia de producto: "enrolar una vez" se garantiza por cara en
toda la flota de luz visible; la huella se replica solo dentro de cada isla
de versión y queda como respaldo por sucursal.

### ADR-018 · Bóveda biométrica cifrada, con consentimiento y borrado en baja

**Tomada (política, pendiente de implementación — doc 13 fase 2).** Se
revierte la decisión de fase 1 de descartar biometría: para replicar hay que
guardar `BIODATA` (plantillas, por tipo+versión) y `BIOPHOTO` (foto). Reglas
no negociables: cifrado en reposo con clave fuera del repo, consentimiento
informado del empleado y cláusula en contratos con clientes, purga automática
al desactivar al empleado, y la ficha muestra *qué* hay registrado pero nunca
el contenido.

### ADR-019 · Replicación: escribir y verificar, jamás borrar-antes-de-escribir

**Tomada (diseño, pendiente de implementación — doc 13 fase 3).** BioTime
borra la plantilla en el destino y luego escribe; un corte a mitad deja a la
persona sin poder marcar. Nosotros: `DATA UPDATE` primero, verificación por
ACK y `DATA COUNT`, y solo entonces se toca lo viejo. El alcance de la
réplica es **por empleado** (no "toda la empresa a todos los equipos"):
respeta la capacidad de equipos chicos (`MaxUserCount`/`MaxFaceCount` de los
MB-VL) y el principio de mínimo dato necesario. El PIN lo asigna siempre el
servidor (autoridad única): sin eso, dos sucursales pueden dar el mismo PIN a
personas distintas y el marcaje global (fase 1) se vuelve ambiguo.

### ADR-020 · El permiso es un documento: página completa, no modal

**Tomada e implementada (2026-09-23).** Excepción explícita a ADR-011. La
**solicitud** y el **detalle** de un permiso viven en páginas propias
(`/permisos/nuevo`, `/permisos/:id`), no en modales, porque:

- RRHH **imprime la hoja como prueba documental** — por eso el detalle incluye
  el recorrido, el hilo completo y un pie de firmas, y esconde los controles
  con `.no-print`.
- Se pide como un correo: primero se ve **a quién le llega** (jefe de área →
  RRHH), después el asunto y el mensaje. Un modal invita a escribir dos líneas
  apuradas; la página invita a explicar, y el texto es lo que después se lee
  para aprobar.

La **configuración** del flujo sigue en modales, como manda ADR-011: son cosas
distintas — una se llena una vez y se archiva, la otra se ajusta al pasar.

### ADR-021 · El organigrama del flujo con OrganizationChart, sin librería de grafos

**Tomada e implementada (2026-09-23).** El mapa de aprobación (Configuración →
Flujo de permisos) se dibuja con **`OrganizationChart` de PrimeNG**, que ya
está instalado y tematizado con los tokens Gemmatex (ADR-012).

Se evaluaron `ngx-vflow`, `@foblex/flow`, `mermaid`, `ngx-graph` y GoJS. Se
descartaron porque el mapa **es un árbol de tres niveles** (RRHH → área →
jefe), no un grafo libre: traer una librería de grafos —con su dependencia,
su estilado propio y su mantenimiento— para eso es desproporcionado. GoJS
además es de licencia paga.

**Cuándo reabrir esta decisión:** si la cadena pasa a tener más de dos etapas
o a variar por área, ahí un editor de flujo con arrastrar-para-conectar se
gana su lugar y `ngx-vflow` sería el candidato.

Las áreas sin jefe se pintan en rojo en el mapa: no bloquean a nadie (su
etapa 1 no existe y el permiso va directo a RRHH), pero el hueco se ve.

### ADR-022 · Vacaciones: el saldo se calcula, no se guarda

**Tomada e implementada (2026-09-23).** El saldo de vacaciones de cada
persona **no se almacena**: se recalcula cada vez a partir de tres cosas que sí
se guardan — la fecha de ingreso (`empleado_ficha.fecha_ingreso`), los
permisos aprobados de tipo `vacacion` o `a_cuenta_vacacion`, y los ajustes
manuales de RRHH (`vacacion_ajuste`, con signo y motivo, auditados). Igual que
las faltas y los retrasos: si RRHH corrige un permiso o una fecha, el saldo se
acomoda solo y no queda nada desincronizado.

La regla vive en `libs/domain/src/vacaciones/saldo.ts` como función pura con
tests, y la base legal está transcrita en `docs/16_VACACIONES.md`: LGT art. 44
(mod. DS 3150) para el nacimiento del derecho y la escala 15/20/30 días
hábiles; DS 224 art. 33 (mod. DS 4709, 2022) para acumulación, fraccionamiento
en hasta 3 períodos, medias jornadas hasta 5 días y compensación solo al
retiro.

**Día hábil = día que esa persona debía trabajar según su horario, sin
feriados.** Lo decide el mismo `turnoDelDia` que usa el reporte de asistencia
(cadena ADR-013), así "hábil" significa lo mismo en los dos lugares. Quien
trabaja sábados los consume; quien no, no. La alternativa lunes-a-viernes fija
queda como regla configurable por empresa (`ajuste` clave `vacaciones`), junto
con el adelanto (saldo negativo con aprobación de RRHH), el umbral de alerta
por acumulación y el cruce de escala al cumplir 5/10 años.

**Cuándo reabrir:** si una empresa cliente necesita una escala distinta a la
boliviana (otro país) la escala pasa a la misma tabla de reglas; hoy es la
constante `ESCALA_BOLIVIA` con el cruce como único parámetro.

### ADR-023 · Áreas con jerarquía y jefe efectivo

**Tomada e implementada (2026-09-24).** Un área puede **depender de otra**
(`area.padre_id`), como en el organigrama real de la empresa (Comercial →
Ventas, Marketing, Tienda). El flujo de permisos (ADR-010) sigue siendo de dos
etapas, pero el **jefe de la etapa 1 es el jefe efectivo**: el propio del área
o, si no tiene, el del área madre más cercana que tenga uno. Un área hija con
jefe propio corta la herencia.

Por qué: en el organigrama oficial (GES-DOC-001 v12) las sucursales no son
áreas sino sedes, y las áreas reales tienen niveles (Jefe Comercial → Jefe
Nacional de Ventas → asesores). Con áreas planas había que repetir jefes en
cada sub-área o dejar la mitad "sin jefe → RRHH". Con herencia se configura el
organigrama tal cual y cada persona queda en su área funcional conservando su
sucursal.

Dónde vive: `apps/api/src/config/areas.service.ts` (`jefesEfectivos`,
`cubiertasPor`, `sinJefeEfectivo`), usado por permisos (bandeja, cadena,
autorización, notificaciones, historial) y por el organigrama de
Configuración. Un jefe de área madre ve en su bandeja las solicitudes de las
áreas hijas sin jefe propio.

Configuración (para vender el sistema sin acompañamiento): en "Áreas y jefes"
se crea el área, se dice de quién depende, se le asignan jefes y **se eligen
las personas** con un selector múltiple; "Organigrama y permisos" dibuja el
árbol con quién aprueba en cada nodo; "Cargos" mantiene el catálogo que usan la
ficha y la plantilla de importación (`ajuste` clave `cargos`).

**Agenda y anuncios (2026-09-24).** También miran la jerarquía, con un
alcance distinto al de los permisos: para aprobar manda el jefe inmediato,
pero para asignar tareas, publicar anuncios y ver la agenda del equipo un jefe
llega a **todo lo que cuelga de sus áreas**, tengan o no jefe propio
(`subarbolDeJefe`): el jefe de Comercial asigna y publica a Ventas, Tienda y
Marketing; el gerente, a toda la empresa. Del lado de quien recibe, cada
persona ve lo dirigido a **su área y a las de arriba** (`alcanceDe`): un
anuncio para Comercial le llega a la gente de Ventas, y las notificaciones se
mandan a toda la rama.

**Addendum (2026-09-24) · a quién le toca aprobar queda escrito.** Al crear
la solicitud se decide y se guarda en `permiso.aprobador_area_id` el área cuyos
jefes aprueban la etapa 1: se sube desde el área de la persona hasta la primera
que tenga **un jefe distinto del que pide**. Así un jefe no se aprueba a sí
mismo: su permiso va al jefe del área de arriba (típicamente Gerencia
General), y de ahí a RRHH. Sin nadie en la cadena queda `null`: no hay etapa 1
y RRHH cierra con una sola aprobación. La bandeja, la autorización y las
notificaciones miran ese campo, no la jerarquía en vivo: cambiar el organigrama
no reenruta lo que ya está en trámite. Reemplaza la regla vieja de ADR-010
"la solicitud de un jefe salta su etapa".

Con Gerencia General como raíz del organigrama y el gerente como su jefe,
Sistemas, Soporte, Almacén y Contabilidad (y sus jefes) piden al gerente sin
configurar nada más.

**Roles y organigrama (2026-09-24).** El rol de usuario acompaña al
organigrama, no al revés: nombrar jefe a alguien con rol Trabajador lo pasa a
Jefe de área; quitarle la última jefatura lo devuelve a Trabajador (RRHH y
admin no cambian). En Usuarios no se puede bajar a Trabajador a quien dirige
áreas: primero se lo quita del área y el rol cambia solo. Cualquier usuario
activo es candidato a jefe. El organigrama avisa si alguien tiene rol Jefe de
área sin dirigir ninguna. Todo queda en auditoría: `usuario.rol` (con el
motivo: nombrado jefe de X / dejó de ser jefe de X), `area.agregar_jefe`,
`area.quitar_jefe`, `empleado.editar` (cambio de área, con antes y después) y
`area.miembros`. De paso: `usuario.editar` guardaba en la auditoría la fila
completa del usuario, hash de clave incluido; ahora guarda solo los campos
visibles.

**Cargos por área y jefatura (2026-09-24).** El catálogo de cargos deja de
ser una lista plana: cada cargo pertenece a un área y uno de ellos es la
jefatura de esa área (`ajuste 'cargos'` → `{lista: [{nombre, areaId,
jefatura}]}`, las entradas viejas de solo texto se leen como cargo sin
área). Con eso el organigrama dibuja los cargos de cada área como el
oficial, vacantes incluidos (punteados, con un interruptor para ocultarlos),
avisa cuando alguien tiene un cargo de otra área, y si una persona ocupa la
jefatura por su cargo pero no está nombrada jefe, lo sugiere con "nombrar
jefe" a un clic. El panel de cada área dice a quién reporta (el jefe del
área de arriba: aprueba los permisos del jefe, y desde ahí llegan tareas,
anuncios y agenda) y quién es su jefe. Al poner un cargo del catálogo en la
ficha, una persona sin área pasa al área del cargo (auditado como
`empleado.editar` con motivo). Gemmatex en dev queda con seis áreas bajo
Gerencia General y sin sub-áreas: Administración y Finanzas, Comercial,
Operaciones, Recursos Humanos (reporta al gerente, no a Finanzas), Soporte
Técnico y Tecnología y Sistemas (script local `scripts/dev/organigrama-gemmatex-v2.sql`,
fuera del repo: trae el organigrama del cliente y dos empleados de prueba).
La jerarquía de áreas sigue disponible para empresas que la necesiten.

**Cadena de cargos, niveles y jefe directo (2026-09-24).** Cada cargo del
catálogo puede decir a qué cargo reporta dentro de su área (Cajero → Jefe de
Tesorería y Cajas → Jefe de Administración y Finanzas), su nivel
organizacional (gobierno, estratégico, táctico de gestión/coordinación,
operativo de supervisión/ejecución, como el organigrama oficial) y el tipo de
relación: dependencia jerárquica, staff por proyecto o asesoría externa (las
dos últimas se dibujan punteadas y no mandan sobre nadie). Con eso el
organigrama dibuja el árbol de cargos de cada área como el oficial, y el
sistema calcula el **jefe directo** de cada persona: quien ocupa el cargo de
arriba en su misma área (si está vacante, el siguiente de la cadena), y si
la cadena no tiene a nadie, el jefe nombrado del área o el del área de
arriba. Se muestra en el panel del área y en la ficha del trabajador. Por
ahora es informativo: la aprobación de permisos sigue siendo del jefe
nombrado del área (etapa 1) y RRHH; conectar la etapa 1 al jefe directo por
cargo queda como decisión pendiente del usuario (implica que quien ocupa un
cargo con gente abajo tenga bandeja de aprobación). Al guardar el catálogo,
"reporta a" se normaliza al nombre canónico, no puede apuntar a sí mismo y
los ciclos se cortan. Constantes en `libs/shared/src/organigrama.ts`.

## ADR-024 · La cadena de mando del organigrama decide permisos y roles (2026-09-24)

**Contexto.** El organigrama oficial (GES-DOC-001 v12) tiene cadena dentro
de cada área: Cajero → Jefe de Tesorería y Cajas → Jefe de Administración y
Finanzas. Hasta ADR-023 la etapa 1 de un permiso la aprobaba el jefe
nombrado del área (o el del área de arriba), sin mirar el cargo. El usuario
pidió que el sistema sea igual al PDF y que con eso "permisos y roles queden
resueltos".

**Decisión.** Para cada persona se calcula su **cadena de mando**, en orden:
(1) quien ocupa cada cargo de arriba en su misma área, siguiendo "reporta a"
del catálogo (si un cargo está vacante, el siguiente; staff y asesoría
externa no mandan); (2) el jefe nombrado del área; (3) el jefe de cada área
madre, subiendo. El **jefe directo** es el primer escalón (se muestra en el
organigrama y en la ficha). El **aprobador de la etapa 1** es el primer
escalón con alguien que tenga usuario y no sea quien pide; se anota en el
permiso al crearlo (`aprobadorUsuarioIds`, `aprobadorVia`) para que un
cambio posterior del organigrama no mueva lo que ya está en trámite. Sin
nadie con usuario en toda la cadena, la solicitud va directo a RRHH, como
antes. Puede resolver la etapa 1 el aprobador anotado, cualquiera más
arriba en la cadena (si el jefe directo no está, su jefe destraba) y
RRHH/admin. La bandeja muestra solo lo anotado a cada uno.

**Roles.** El rol se deriva del organigrama: quien aprueba la etapa 1 de
alguien o dirige un área es **Jefe de área**; quien no, **Trabajador**.
RRHH y admin no cambian. `sincronizarRoles` corre después de cada cambio
que mueve la cadena (nombrar o quitar jefes, guardar el catálogo de cargos,
cambiar el cargo en la ficha, mover de área, vincular usuarios) y audita
cada cambio como `usuario.rol` con motivo. En Usuarios no se puede bajar a
Trabajador a quien tiene gente a cargo. Quien tiene gente abajo pero no
tiene usuario no puede aprobar: el organigrama lo avisa y sus permisos
suben al siguiente escalón.

**Consecuencias.** Los permisos pendientes de antes del cambio se
rellenaron con los jefes del área que les tocaba (migración
`permiso_aprobadores`). `aprobadorAreaId` se mantiene para el alcance de
lectura de los jefes. Coordinaciones funcionales del PDF (líneas
punteadas entre áreas) no se modelan: no mandan.

**Addendum ADR-024 · todo por cargos (2026-09-24, tarde).** El organigrama
se dibuja por cargos y ya no por áreas: cada caja es un cargo del catálogo
(o uno que alguien tiene en la ficha sin estar en el catálogo, marcado), y
cuelga del cargo al que reporta, que puede ser de otra área (Jefe Comercial
→ Gerente General). El área es solo el color y la agrupación. Arrastrar a
una persona a otra caja le cambia el cargo (`PATCH /empleados/:id/cargo`,
auditado como `empleado.cargo`); el área va con el cargo. La cadena de
mando busca al titular del cargo de arriba en toda la empresa,
prefiriendo a los de la misma área. **Mi equipo** (`equipoDe`) = todos los
que tienen a ese usuario en algún escalón de su cadena, más la gente de las
áreas que dirige como jefe nombrado; es el alcance de tareas del equipo,
asignables, anuncios (áreas donde tiene gente) y detalle de agenda. Los
jefes nombrados por área quedan como respaldo en "Áreas y jefes" y no se
muestran en el organigrama. Aclaración del usuario: el rol de la app
(Trabajador, Jefe de área, RRHH, Admin) es distinto del cargo; el rol solo
se deriva de si el cargo tiene gente abajo.

**Addendum ADR-024 · un solo flujo de configuración (2026-09-24, noche).**
Áreas, Cargos y Organigrama son tres pasos de una misma cosa y ya no se
pisan: **1 · Áreas** es solo nombre y color (se quitaron "depende de", las
sub-áreas, "Personas" y "Jefes"); **2 · Cargos** es la estructura (área,
reporta a, nivel, relación, jefatura) más quién ocupa cada cargo
("Personas", `PUT /cargos/:nombre/personas`) y el **suplente** del cargo
(usuarios que aprueban y ven al equipo junto al titular, o en su lugar si
está vacante); **3 · Organigrama** es la vista, con arrastrar como atajo.
El "jefe nombrado por área" (`area_jefe`) desaparece de la lógica: la
cadena de mando sale únicamente de los cargos y sus suplentes; quien no
tiene un cargo del catálogo arranca en la jefatura de su área. Las áreas
son planas (`padre_id` queda sin uso). Alcance de lectura de permisos,
tareas, anuncios y agenda: la gente a cargo por cadena. Borrar un área se
bloquea si tiene cargos o personas.

## ADR-025 · Eventos para grupos del organigrama (2026-09-25)

**Contexto.** Una reunión de Comercial se armaba invitando a treinta
personas una por una. El evento tenía un campo de área sin uso.

**Decisión.** Al crear o editar un evento se puede invitar a **grupos del
organigrama** además de personas sueltas: *mi equipo* (todos los que tienen
al organizador en su cadena de mando, ADR-024), *un área* donde tenga
gente, *un cargo* que esté enteramente debajo suyo, y *toda la empresa*
(solo RRHH y admin). `GET /agenda/grupos` lista los grupos permitidos con
cuántos tienen cuenta y quiénes no. Los grupos se **materializan** en
invitados al guardar (`evento.grupos` guarda la referencia; un solo grupo
de área deja `evento.areaId`): lo que pase después con el organigrama no
cambia quién fue invitado. Al editar, los grupos se vuelven a expandir con
el organigrama de hoy y se suman a la lista. Quien no tiene cuenta no
recibe invitación: la respuesta lo dice (`sinCuenta`) y la pantalla lo
avisa. La visibilidad del evento sigue siendo por participante.

**Addendum ADR-025 · ausencias del equipo (2026-09-25).** El jefe ve en su
calendario una capa "Ausencias de mi gente" (`GET /agenda/ausencias`):
los permisos aprobados de todos los que tiene a cargo por la cadena de
mando, un ítem por persona y rango, punteado y sin arrastrar; RRHH y admin
ven a toda la empresa. La capa se prende y apaga y la preferencia queda en
el navegador. Al armar un evento, `POST /eventos/ausentes` responde qué
invitados (sueltos o por grupo) estarán de permiso en esa fecha; el
formulario lo consulta medio segundo después de cada cambio de fecha,
hora o invitados y lo muestra antes de guardar; la respuesta de crear y
editar también lo trae (`ausentes`) y la pantalla lo avisa. Las vacaciones
tomadas que se registran como ajuste de saldo no tienen fechas, así que no
aparecen: solo cuentan los permisos con fecha.

## ADR-026 · Recordatorios de eventos en la cola de notificaciones (2026-09-25)

**Contexto.** Nadie recibía aviso antes de un evento. No había ningún
proceso programado en la API.

**Decisión.** Cada evento lleva `recordatorios` (minutos antes; por defecto
un día y quince minutos). Al crear, editar o responder un evento se
rearman sus avisos: se borran los pendientes y se crea una fila
`notificacion_outbox` por invitado (menos los que rechazaron) y por
recordatorio, con `estado = pendiente` y `programadoPara`. Un temporizador
en la API (`RecordatoriosService`, cada minuto) pasa a `enviado` lo
pendiente cuya hora llegó, con una sola sentencia `updateMany`: la cola
vive en la base, un reinicio no pierde nada y dos instancias no duplican.
La campana solo lista y cuenta lo `enviado`. Los eventos de todo el día
cuentan desde las 08:00 de la zona de la empresa. Los avisos cuya hora ya
pasó al crear no se generan. Cancelar el evento borra los pendientes.
Canal: dentro de la app; correo o WhatsApp entrarían por la misma cola.

## ADR-027 · La agenda en el celular por suscripción ICS (2026-09-25)

**Contexto.** La gente vive en el calendario del teléfono; una agenda que
solo existe dentro de la app no se mira.

**Decisión.** Cada usuario tiene un enlace privado
`/api/v1/agenda/ics/<token>.ics` (token aleatorio de 24 bytes, guardado en
`usuario.ics_token`, creado la primera vez que lo pide y regenerable: el
anterior deja de funcionar y queda auditado). El endpoint es **público a
propósito**, sin sesión: lo leen Google Calendar, el iPhone u Outlook. Es
solo lectura y devuelve un VCALENDAR estándar con sus eventos (donde
participa y no rechazó), sus tareas pendientes con fecha, los feriados y
sus permisos aprobados, desde 60 días atrás hasta un año adelante; los de
todo el día van como fechas y los demás en UTC; líneas plegadas a 75
octetos y texto escapado según RFC 5545. `X-PUBLISHED-TTL` de una hora
sugiere la frecuencia de relectura (Google decide la suya). En dev el
enlace apunta a localhost y Google no puede leerlo; en producción sí.
La migración `usuario_ics_token` se escribió a mano porque `migrate dev`
no corre sin terminal cuando agrega una restricción única.

## ADR-028 · Eventos que se repiten (2026-09-25)

**Contexto.** La reunión semanal de área había que crearla cada semana.

**Decisión.** Un evento puede llevar una regla de repetición RFC 5545 en
`evento.recurrencia` (diaria, semanal, cada dos semanas, mensual el mismo
día, mensual el mismo día de la semana, anual; con "hasta" opcional). La
regla la arma la API desde lo que elige el usuario, tomando el día del
instante de inicio en UTC, así cada ocurrencia cae exactamente N semanas o
meses después de la primera (un evento de las 21:00 de La Paz cae en el
día siguiente UTC: se acepta). La serie es **un solo registro**: el
calendario, la agenda de otros y los recordatorios la expanden en lectura
con la librería `rrule` y solo dentro del rango pedido; las ocurrencias no
se arrastran. `evento.excepciones` guarda las fechas (clave UTC
`YYYY-MM-DD` del inicio) canceladas o separadas: "cancelar solo este día"
agrega una excepción y avisa; "editar solo este día" (`POST
/eventos/:id/separar`) crea un evento normal con los mismos datos e
invitados para esa fecha y la quita de la serie. Editar la serie cambia
todas las ocurrencias futuras y pasadas (no hay "desde aquí en adelante").
Los recordatorios de una serie se planifican para las ocurrencias de los
próximos 45 días y se rearman cada seis horas. El ICS exporta `RRULE` y
`EXDATE`, y el calendario del teléfono expande por su cuenta.

## ADR-029 · Permisos por rol y por usuario (2026-09-25)

**Contexto.** Los cuatro roles (Trabajador, Jefe de área, RRHH, Admin)
estaban cableados en guards y servicios con `u.rol === ...`. No se podía,
por ejemplo, que RRHH controlara la asistencia de todos sin ver la agenda
de todos, ni dar a una persona puntual un permiso más.

**Decisión.** Un **catálogo de permisos** (`libs/shared/src/permisos.ts`):
capacidades concretas agrupadas en Equipo, Toda la empresa y Sistema, con
un juego de fábrica por rol que reproduce exactamente lo que cada rol
hacía. Los permisos efectivos de un usuario = fábrica del rol + ajustes del
rol + casilla vieja "edita marcas" (RRHH) + excepciones del usuario, y
viajan en la sesión (`UsuarioSesion.permisos`, `/auth/me`). La API exige
con `@Permiso('clave')` (reemplaza a `@Roles` en las rutas) y con
`tiene(u, 'clave')` dentro de los servicios; la web muestra u oculta con
`auth.tiene()` (menú y componentes). Los ajustes viven en el ajuste
`'permisos'` de la empresa (`{roles, usuarios}`, solo lo que difiere de
fábrica), con caché de 10 s por request: un cambio aplica al instante.
Pantalla: Configuración → Permisos, matriz por rol (celdas ajustadas con
un punto) y excepciones por usuario ("como su rol / sí / no"); "Volver a
fábrica". **Salvaguardas:** el admin no puede perder Usuarios,
Configuración ni la pantalla de permisos (el servidor descarta ese
ajuste); "aprobar los permisos de mi gente" es fijo, lo decide el
organigrama (ADR-024). El rol sigue existiendo como etiqueta y como
juego de fábrica; ya no decide nada por sí solo salvo dónde arranca cada
uno. Todo cambio queda auditado (`permisos.configurar`).

## ADR-030 · Biblioteca de documentos con audiencia (2026-09-25)

**Contexto.** La empresa quiere que cada persona vea desde el Inicio sus
manuales de funciones, las políticas y los formularios (permiso, anticipo)
en PDF, para verlos y descargarlos. Como en los "recursos de interés" de
Bizneo, pero con audiencia.

**Decisión.** Tabla `documento`: PDF guardado en la base como `Bytes`
(mismo mecanismo que las fotos de anuncios; hasta 10 MB, se valida la
cabecera `%PDF-`), con título, descripción, categoría (manual, política,
formulario, otro), orden y **audiencia** por rol, por cargo y por área;
vacío significa toda la empresa y varias condiciones se combinan con Y.
`GET /documentos` devuelve los que le tocan al que mira (según su rol, el
cargo de su ficha y su área); `GET /documentos/:id/archivo` lo sirve en
línea o como descarga con `?descargar=1`, y también exige la audiencia.
Administrar (subir, editar, reemplazar, archivar) requiere el permiso
`documentos.gestionar` (fábrica: RRHH y admin) en Configuración →
Documentos, y queda auditado. En el Inicio, la tarjeta "Recursos de
interés" lista los documentos con ver y descargar y, debajo, los accesos
rápidos. No hay versiones ni acuse de lectura: si hacen falta, se agregan
sobre esta tabla.

## ADR-031 · Reacciones con emoji en los anuncios (2026-09-25)

**Contexto.** El tablón tenía un solo "me gusta"; el tablón de referencia
(Bizneo) muestra reacciones con varios emojis y sus conteos.

**Decisión.** La tabla `anuncio_me_gusta` gana la columna `emoji` (por
defecto 👍, así lo viejo sigue valiendo): **una reacción por persona y
anuncio**; repetir el mismo emoji la quita, elegir otro la cambia.
`POST /anuncios/:id/reaccion {emoji}` con seis emojis permitidos (👍 ❤️ 🎉
👏 😂 🙌); `/megusta` queda como alias de 👍. El listado trae `reacciones`
(conteo por emoji, de más a menos) y `miReaccion`. La tarjeta muestra las
reacciones existentes como chips (la mía resaltada) y un selector con los
seis; el cambio es optimista y se corrige con la respuesta. En el Inicio,
"Ver detalle" abre la tarjeta completa (fotos, video, comentarios) en un
diálogo, sin salir de la página.

**Adenda (2026-09-25, tarde) · la tarjeta del Inicio, estilo Instagram.**
Pedido: "que sean cuadrados… sin perder el tamaño ya logrado". La foto (o
la miniatura del video) va en un **cuadrado del ancho de la tarjeta**, entera
y sin recortar (`object-contain`) sobre ella misma desenfocada, así no se
achata ni se corta un flyer; con varias fotos se muestra la primera y un
"+N". Sin foto ni video, el texto ocupa ese mismo cuadrado en un panel azul
suave: corto, grande y centrado; largo, normal con un degradado abajo. La
fila del carrusel se estira a la tarjeta más alta (pies parejos), cada
tarjeta ocupa el 85 % / 58 % (md) / 44 % (2xl) del ancho, y un degradado en
el borde derecho dice que hay más. La miniatura de YouTube usa
`maxresdefault` y cae a `hqdefault` (agrandada para recortar sus franjas)
si no existe.

## ADR-032 · Tablon de anuncios: lectura confirmada, eventos en la agenda y detalle con enlace (2026-09-25)

**Contexto.** /anuncios era una columna angosta con la tarjeta vieja: no se
podia buscar, filtrar por no leidos ni ver archivados; "visto" se marcaba al
entrar a la pagina (todo junto, aunque no se hubiera leido); quien publicaba
no sabia quien lo leyo; los eventos no llegaban a la agenda; las fotos no se
podian cambiar despues de publicar; y cualquiera de la empresa que supiera el
numero podia abrir, comentar o bajar las fotos de un anuncio de otra area.

**Decision.**
- **Visibilidad unica.** Un solo filtro (`alcance`) decide que anuncios me
  tocan: toda la empresa, mis areas y lo mio (quien gestiona el tablon ve
  todo). Se aplica al listado, el detalle, las fotos, los comentarios, las
  reacciones y los vistos. Archivado solo lo ve quien lo gestiona, y solo
  para leer.
- **Visto = estuvo en pantalla.** La tarjeta se marca vista cuando estuvo un
  segundo visible (60 % o media pantalla). Lo propio cuenta como leido.
- **Lectura para quien publica.** "Visto por X de Y": la audiencia es la
  gente activa a la que le llega (toda la empresa o el area), sin el autor.
  `GET /anuncios/:id/lectores` lista quienes lo vieron, quienes faltan y
  otros que lo vieron sin ser audiencia. `POST /anuncios/:id/recordar` avisa
  en la campanita a los que faltan, una vez por hora (queda en auditoria).
- **Eventos en la agenda.** "Agregar a mi agenda" crea un evento propio
  vinculado (`evento.anuncio_id`, migracion `anuncio_en_agenda`). Si el
  anuncio cambia de fecha, lugar o titulo, esos eventos lo siguen y se avisa
  del cambio de horario; si deja de tener fecha, se cancelan. A las 00:00
  de la empresa es "todo el dia"; con hora, dura una hora.
- **Listado con filtros.** `GET /anuncios?filtro=&q=&desde=&limite=`
  (todos, noLeidos, fijados, eventos, proximos, mios, archivados; busqueda
  sin mayusculas en titulo y texto) y `GET /anuncios/resumen` con los
  conteos. Sin parametros sigue devolviendo los ultimos 50 (el Inicio).
- **Detalle con enlace.** `GET /anuncios/:id` y `/anuncios?id=5` abren el
  detalle; las notificaciones del tablon llevan ahi. Con foto o video y
  pantalla ancha, el detalle es estilo Instagram (media a la izquierda,
  texto y comentarios a la derecha); solo texto, una columna.
- **Edicion.** Las fotos se pueden sacar y sumar al editar (hasta 4); se
  pueden arrastrar o pegar con Ctrl+V. Quien publica modera los comentarios
  de su anuncio. Archivar pide confirmacion en la tarjeta y se restaura
  desde Archivados.

**Consecuencias.** La pagina usa todo el ancho con la grilla de tarjetas
cuadradas del Inicio; el detalle es un componente compartido
(`anuncio-dialogo`). El modulo de anuncios importa el de agenda
(`EventosService`, `RecordatoriosService`).

## ADR-033 · Inicio v2 según maqueta y foto de perfil corporativa (2026-09-26)

**Contexto.** El usuario entregó una maqueta del Inicio (`maqueta-inicio (2).html`)
como fuente de verdad: "Mi día" arriba, tres columnas 1 : 2 : 1.13 a la misma
altura y el tablón como carrusel con comentarios. Pidió además que cada persona
pueda subir su foto corporativa, para que los avatares dejen de ser iniciales.

**Decisión.**
- **Solo el contenido de /inicio.** Menú lateral y barra superior no cambian.
  Los estilos viven en `features/inicio/inicio-v2.css`, cuelgan todos de
  `.inicio-v2` y usan variables `--gx-*` con los colores y medidas de la
  maqueta (azul `#0B4DB5`). Adentro de `.inicio-v2` se redefinen los tokens de
  la app y de PrimeNG, así el diálogo de detalle del anuncio toma el mismo
  estilo sin tocar /anuncios. La fuente es la de la app.
- **Mi día.** Cronómetro con su estado real, "Ver mis fichajes" (las marcas
  vienen del biométrico: no hay marcación web), barra de Pomodoro con sus
  opciones en un popover, línea del turno 06–20 h con la marca AHORA y la
  semana en siete fichas.
- **Tablón.** Tarjeta propia del Inicio (`tablon-inicio`): foto apaisada
  entera, reacciones, contadores, el último comentario y una caja que comenta
  directo. Sin "me gusta" ni respuestas por comentario: se responde con otro
  comentario. Las reacciones suman ☕ y 😄 (ocho en total).
- **Celebraciones.** Solo cumpleaños, con ícono y sin emoji.
- **Foto de perfil corporativa.** Tabla `empleado_foto` (migración
  `foto_de_perfil`). La sube el trabajador desde Mi perfil o RRHH desde la
  ficha (`PUT/DELETE /mi-ficha/foto`, `/empleados/:id/foto`); la web la
  recorta en cuadrado y la achica a 512 px. `GET /empleados/:id/foto` la
  sirve a cualquiera de la empresa; la ficha guarda la ruta con `?v=` para que
  el navegador la renueve. Autores y comentarios del tablón, "no han fichado"
  y ausencias de hoy traen la foto; si no hay, iniciales de color.
- Por debajo de 1280 px el Inicio pasa a una columna: Mi día, tablón,
  pendientes y tareas primero.

**Consecuencias.** El Inicio usa un azul apenas distinto al del resto de la
app, a propósito y solo ahí. La marcación desde la calle queda para la app de
vendedores, que se encarará aparte.

## ADR-034 · Formato único de las tarjetas del tablón y encuadre de fotos (2026-09-26)

**Contexto.** Cada foto tenía su proporción: mostradas enteras con los costados
desenfocados, cada anuncio se veía distinto. Recortarlas al centro sin más
cortaba lo importante (textos de flyers, logos).

**Decisión.**
- **Un marco 16:9 para todas las tarjetas**, en el carrusel del Inicio y en la
  grilla de /anuncios. La foto llena el marco (`object-fit: cover`).
- **Encuadre al publicar.** En el editor cada foto se muestra en ese marco y
  quien publica la arrastra y la acerca para elegir qué se ve. Se guarda por
  foto (`anuncio_foto.encuadre_x`, `encuadre_y`, `zoom`; migración
  `encuadre_de_fotos`): punto a la vista en % y acercamiento de 1 a 3. Si la
  foto que se sube no es apaisada, el encuadre se abre solo. Las fotos viejas
  quedan centradas hasta que alguien las reencuadre.
- **La foto original no se pierde:** el detalle y el visor la muestran entera.
- **Solo texto, en el mismo marco** (como el tablón de Bizneo): la primera
  línea grande y el resto debajo, desvanecido al pie; un texto corto de una
  línea va grande y centrado.

## ADR-035 · Estado del equipo según dónde marcó cada uno (2026-09-26)

**Contexto.** El Inicio mostraba cuántos trabajaban hoy, sin decir dónde. El
usuario pidió prepararlo para cuando se marque fuera de la oficina (la futura
app de vendedores) y mostrar si alguien marcó en otra sucursal.

**Decisión.** `GET /dashboard/metricas` devuelve `trabajandoHoy` con cuatro
grupos, según la primera marca del día de cada persona presente:
- **En su oficina:** biométrico de su sucursal.
- **En otra sucursal:** biométrico de otra sucursal (`marcoEn` dice cuál).
- **Fuera de la oficina:** origen `movil`, valor nuevo de `OrigenMarcacion`
  (migración `origen_movil`) reservado para la app de vendedores. Nada lo
  genera todavía; el Inicio muestra el grupo con un texto que lo explica.
- **Registrado a mano:** marca manual de RRHH; solo aparece si hay alguna.

En el Inicio, "Estado de mi equipo" queda como el de Bizneo: no han fichado,
ausencias y trabajando, con pilas de caras (foto o iniciales) que al pasar el
mouse dicen quién es, dónde marcó y a qué hora.

## ADR-036 · Agenda v2 según maqueta (2026-09-28)

**Contexto.** La Agenda tenía el calendario con la barra de FullCalendar, una
leyenda de colores debajo y las tareas en pestañas de PrimeNG. Se pidió
llevarla a la maqueta (estilo Google Calendar) sin tocar el menú lateral, el
encabezado, el backend, las rutas ni los datos que pide el calendario.

**Decisión.**
- **Barra propia** en lugar de la de FullCalendar (`headerToolbar: false`):
  ☰, "+ Crear" (solo con el panel oculto), Hoy, ‹ ›, el título del mes, una
  lupa que filtra por título y el selector de vista (Año, Mes, Semana, Día y
  Lista).
- **Panel izquierdo plegable**, con Crear, un mini calendario que lleva a la
  fecha, "Buscar personas" (superpone la agenda de un compañero, como el
  selector de antes) y **capas** que reemplazan la leyenda:
  - Mis calendarios: Eventos, Citas, Tareas y Permisos.
  - Otros calendarios: Ausencias de mi equipo, Cumpleaños y Feriados en
    Bolivia.

  Las capas se guardan en el navegador (`agenda.capas`, que respeta las
  preferencias viejas de cumpleaños y ausencias). El ☰ recuerda si el panel
  está oculto (`agenda.panel.oculto`) y avisa a FullCalendar para que se
  redimensione. Por debajo de 1280 px el panel arranca oculto.
- **Panel derecho:**
  - "Mis tareas" mantiene la misma lógica: tarea rápida, Pendientes, Hechas y
    Equipo, completar, cancelar y editar.
  - "Próximas ausencias" muestra los próximos 30 días: las del equipo para
    quien lo ve, o los permisos aprobados propios para los demás.
- **Calendario, solo apariencia:**
  - Números centrados; hoy va en un círculo azul.
  - Los días de otro mes van atenuados.
  - Las barras de varios días usan un color por tipo: ausencias naranja,
    permisos lila.
  - Lo que dura un día se muestra como punto y título.
- **Vista Año al estilo Google:**
  - Muestra doce meses chicos: 4 columnas, o 6 en pantallas anchas, y menos
    en pantallas angostas.
  - Cada día con algo lleva el número en negrita y hasta tres puntos de color,
    uno por tipo.
  - Hoy va en un círculo azul, y el mes en curso tiene un fondo suave.
  - Al tocar un día se abre un recuadro con lo que hay ese día; cada item
    abre su detalle como en el calendario. El recuadro también ofrece "Ver el
    día" y "Agendar".
  - El nombre del mes lleva a la vista de ese mes.

  FullCalendar sigue en su vista de año, oculta, para la navegación y para
  traer los datos. Los meses chicos se arman con lo que cargó (`eventsSet`).
  Así la búsqueda, las capas y "Buscar personas" funcionan igual en la vista
  Año.
- **Vista Lista en tabla, centrada en las tareas:** la primera versión, con
  los items día por día, se descartó ("se ve feo").
  - **Tabla principal:** "Tareas de la semana", con las que tienen fecha
    límite en la semana. Las columnas son marcar como hecha, tarea (con su
    nota), prioridad, asignada a, asignada por, fecha límite ("Hoy · lun 28
    sep") y estado (pendiente, vencida o hecha).
  - **Al tocar una fila** se abre la tarea.
  - **Agenda de alguien de tu equipo:** el jefe ve el detalle de esas tareas,
    porque se cruzan con su pestaña Equipo.
  - **"También esta semana":** debajo, una fila por cada ausencia, permiso,
    evento, feriado o cumpleaños, no una por día. Las columnas son cuándo,
    qué, tipo y detalle.
  - **Celular:** cada fila pasa a ser una tarjeta, y cada dato dice qué es.
- **"Ver agenda de…" en la barra:** es el selector de la versión anterior, con
  búsqueda y una × para salir. Queda siempre a mano, aunque el panel izquierdo
  esté oculto; "Buscar personas" del panel hace lo mismo.
  - **Qué ve cada rol** (el backend no cambia; se configura en Configuración →
    Permisos):
    - Cualquiera puede elegir a cualquiera.
    - Con "Agenda de todos" (admin y RRHH de fábrica) se ve todo con detalle.
    - Con "Agenda de mi equipo" (jefes) se ven con detalle su gente y su área.
    - El resto ve con detalle solo a los de su misma área.
    - Fuera de eso, los eventos y permisos salen como "Ocupado" y las tareas no
      se ven.

  Los estilos van en `agenda-v2.css`, colgados de `.agenda-v2` e importados
  desde `styles.css`, igual que el Inicio v2. Las variables se comparten con
  `.inicio-v2`.

Se mantienen:
- Crear, editar, arrastrar y estirar eventos.
- Seleccionar un rango para agendar.
- Detalle de la ausencia.
- Mis citas y "En mi celular" (ahora como enlaces al pie del panel izquierdo).
- El botón flotante en el celular.
- El formulario de Crear, que sigue ofreciendo Tarea, Evento y Cita.

## ADR-037 · Anuncios v2: muro de una columna según maqueta (2026-09-28)

**Contexto.** /anuncios era una grilla de tarjetas cuadradas: para leer,
reaccionar o comentar había que abrir cada anuncio. Se pidió llevarlo a la
maqueta (`maqueta-anuncios.html`), estilo red social interna.

**Decisión.**
- **Encabezado:** "Anuncios", buscador en pastilla y "Publicar".
- **Izquierda:** los filtros con su conteo (Todos, Sin leer, Fijados, Eventos,
  Mis publicaciones, Archivados) y las **áreas**.
  - Tocar un área filtra, junto con el filtro elegido; tocarla de nuevo la
    quita.
  - Para esto la API suma `area` al listado (0 = toda la empresa) y `porArea`
    al resumen. Es solo lectura y no cambia qué ve cada uno.
- **Centro:**
  - **Composer:** Foto (las fotos elegidas entran directo al editor), Video
    (el editor recuerda dónde va el enlace de YouTube), Evento y a quién le
    llega.
  - **Cada publicación completa:** autor con foto, hace cuánto, área como punto
    de color (no pastilla) y "Nuevo". También título, texto con "Ver más",
    evento con "Agregar a mi agenda", y foto 16:9 con su encuadre y "+N"
    (ADR-034).
  - **Video:** se reproduce ahí mismo.
  - **Reacciones y lectura:** los emojis con el total, los comentarios y
    "Visto por X de Y".
  - **Me gusta / Comentar / Reaccionar:** Me gusta reacciona con 👍 y, si ya
    reaccionaste, lo quita.
  - **Comentarios:** el primero a la vista y "Ver N comentarios más", como en
    el Inicio. Se piden recién cuando la publicación se acerca a la pantalla.
  - **Menú "…":** lo de siempre para quien publicó, más "Abrir en grande" y
    "Copiar enlace" para todos.
- **Derecha:** próximos eventos, "¿Quién leyó lo mío?" y cumpleaños de los
  próximos 30 días (sin emoji).
- **El detalle sigue en su diálogo con enlace propio (`?id=`):** lo abren el
  título y la foto, y lo usan las notificaciones. Tiene la galería completa y
  quién reaccionó.
- **Pantallas medianas:** los filtros pasan a una fila de chips.
- **Celular:** una sola columna.
- **Estilos:** van en `anuncios-v2.css`, colgados de `.anuncios-v2`, con las
  variables compartidas del Inicio y la Agenda.

**Lo que no se tomó de la maqueta:**
- **Área como pastilla de color:** va como punto. Al usuario no le gustan las
  pastillas.
- **"Fijado por RR.HH.":** la API no guarda quién fijó; dice "Fijado".
- **"Asistiré" con asistentes, "Me gusta / Responder" en comentarios y
  "Saludar" en cumpleaños:** no existen en el backend.
- **Duración del video:** YouTube no la da sin su API.

## ADR-038 · Los avisos de la agenda abren lo que nombran (2026-09-28)

**Contexto.** Revisando las conexiones entre páginas, los avisos del tablón ya
abrían su anuncio (`/anuncios?id=`), pero los de la agenda llevaban al
calendario sin abrir nada. Por ejemplo, "Te invitaron a… Toca para
responder" obligaba a buscar el evento a mano, aunque el aviso ya traía su
`eventoId` o `tareaId`. Tampoco "Agenda en mi celular" del Inicio abría el
enlace.

**Decisión.**
- **Enlaces de la agenda:**
  - `/agenda?evento=ID` va a la fecha del evento y lo abre como si lo tocaran.
    Ahí se responde la invitación o se ve el cambio o la cita.
  - `/agenda?tarea=ID` abre la tarea.
  - `/agenda?celular=1` abre el enlace para el teléfono.
  - Funcionan aunque ya estés en la agenda, la URL se limpia sola y si el
    evento o la tarea ya no están, un aviso lo dice.
- **Quién los usa:**
  - La campanita, en invitación, evento actualizado, recordatorio, cita
    reservada y tarea asignada. "Evento cancelado" sigue yendo al calendario.
  - Los avisos del Inicio, con la misma regla.
  - "Agenda en mi celular" del Inicio.
- **Evento sumado desde un anuncio:** la agenda sabe de qué anuncio viene
  (`anuncioId` en la API).
  - No se arrastra ni se edita, porque su fecha la pone el anuncio.
  - Dice de dónde viene y tiene "Ver anuncio". Cancelarlo se llama "Quitar de
    mi agenda" y se puede volver a sumar desde el anuncio.

## ADR-039 · Rendimiento del tablón con 2000 anuncios (2026-09-28)

**Contexto.** Se midió cómo responde el tablón con 2000 anuncios publicados.
La carga fue en dev (`scripts/dev/carga-anuncios-2000.sql`, que no está en el
repo) y simuló dos años de uso:
- 715 anuncios con fotos reales de ~300 KB.
- 55 000 lecturas, 7 700 reacciones y 2 400 comentarios.
- 66 000 avisos en la campanita.

**Hallazgos.**
- **API:** con 2000 anuncios los pedidos siguen entre 15 y 31 ms. La única
  consulta que crecía con la historia eran los contadores (`_count` de
  Prisma), que agrupaban las tablas enteras de lecturas, reacciones y
  comentarios en cada página.
- **Fotos:** el muro bajaba la foto original de 1600 px para mostrarla a 680
  px o menos: 3,1 MB al abrir y 22 MB tras 10 páginas.
- **Regresión propia:** además, el visor a pantalla completa bajaba la
  original de cada publicación aunque nunca se abriera. Su contenido se crea
  aunque el diálogo esté oculto.
- **Comentarios:** cada publicación con comentarios hacía su propio pedido; con
  240 anuncios fueron 88 pedidos.
- **Inicio:** traía 50 anuncios para mostrar 6.

**Decisión.**
- **Fotos:** el navegador arma, al publicar, una versión de 1080 px (≈ un
  tercio del peso). La API la guarda en `anuncio_foto.miniatura`, una
  migración aditiva. El muro, el Inicio y las miniaturas la piden con
  `?tam=vista`; el detalle y el visor usan la original. Las fotos viejas sin
  versión chica se sirven como antes.
- **Visor:** solo se arma cuando se abre.
- **Contadores:** se cuentan solo para los anuncios de la página, sin
  depender de la historia.
- **Comentarios:** el primer comentario viaja con cada anuncio; la lista
  entera se pide recién con "Ver N comentarios más".
- **Resumen:** busca las áreas de la persona una vez, no una por conteo.
- **Inicio:** pide 6 sin leer y 6 últimos.

**Resultado con 2000 anuncios.**

| | Antes | Ahora |
|---|---|---|
| Fotos al abrir el muro | 3,1 MB | 0,1 MB |
| Fotos tras leer la primera página | 3,1 MB | 1,1 MB |
| Fotos con 10 páginas (240 anuncios) | 21,8 MB | 7,9 MB |
| Pedidos a la API con 240 anuncios | 109 | 20 |
| Memoria con 240 anuncios | 32 a 46 MB | 26 MB |

La primera página de la API bajó de 30 a 15 ms. El scroll se mantiene a 60
cuadros por segundo con 240 anuncios en pantalla.

**Pendiente, para cuando crezca más:**
- **Fotos en la base:** 2000 anuncios suman unos 370 MB, que pesan en los
  respaldos. Llevarlas a disco o a un almacenamiento de objetos es un cambio
  mayor.
- **Avisos de la campanita:** se acumulan (uno por persona por anuncio).
  Conviene borrar los leídos de más de seis meses.
- **Búsqueda:** si pasa de ~20 000 anuncios, un índice trigram para buscar.

## ADR-040 · Mi asistencia v2 según maqueta, con panel lateral del día (2026-09-28)

**Contexto.** /mi-asistencia mostraba cinco indicadores sueltos y una tabla. Se
pidió llevarla a las maquetas `maqueta-asistencia.html` (la página) y
`maqueta-asistencia-detalle-dia.html` (el panel del día), sin tocar el menú, el
encabezado, la API ni el cálculo de retrasos y horas.

**Decisión.**
- **Estados del día:** se calculan en la web (`estado-dia.ts`) con lo que ya
  manda `/mi-asistencia`.
  - Los estados son Asistió, Retraso, Sin salida (entrada sin salida), Revisar
    (salida sin entrada o marcado por el motor), Falta, Permiso,
    Feriado/Descanso, y "En curso" para hoy con la entrada marcada.
  - Los días que vienen no tienen estado: no son faltas todavía. Por eso el
    resumen cuenta hasta hoy, a diferencia del resumen de la API, que cuenta
    como falta los días laborables que faltan del mes.
  - Retrasos y horas son los del motor.
- **Resumen en tres columnas:**
  - **Porcentaje:** asistidos sobre días laborables, con la variación contra
    el mes anterior (se pide el mes anterior al mismo endpoint).
  - **Barra apilada:** completos, sin marca y faltas; tocar un tramo filtra la
    tabla. Debajo: retraso, permisos con su rango, y horas con las esperadas
    (calculadas con el horario del turno).
  - **Horas por semana:** el valor va en la barra más alta y en las demás al
    pasar el mouse.
- **Calendario "Tu mes de un vistazo":** tocar un día lo muestra en "Detalle
  del día"; doble clic abre el panel.
- **"Requiere tu atención":** filtra la tabla, o abre el formulario o el
  detalle si hay uno solo.
- **Tabla del mes:** filtros con conteo; tocar una fila abre el panel.
- **Panel lateral de 440 px:** el fondo se oscurece.
  - Tiene flechas ‹ › (y ← → del teclado), y se cierra con ✕, Esc o el fondo.
    En el celular sube desde abajo a pantalla completa.
  - Muestra la línea de tiempo 07–20 h con el horario esperado punteado y lo
    trabajado en verde, más el resumen y todas las marcas. Las que faltan
    dicen "Sin marcar", y las de sobra también aparecen.
  - Cada marca muestra su origen y su sucursal, y el panel tiene el historial
    de correcciones (ADR-041).
- **Sin "Justificar":** a pedido del usuario no queda ningún botón ni enlace
  "Justificar"; para pedir permiso está "+ Solicitar permiso".
- **Pantalla completa:** /mi-asistencia se suma a las páginas de pantalla
  completa del shell, como Inicio, Agenda y Anuncios.
- **Estilos:** en `mi-asistencia-v2.css` bajo `.asistencia-v2`, con las
  variables compartidas y la fuente de la app.

**Lo que no se tomó de las maquetas (no hay flujo):**
- **"Solicitar corrección":** no hay pedido de corrección para el trabajador.
  El botón avisa "Todavía no disponible".
- **"Exportar":** no existía; el botón avisa "Todavía no disponible".

## ADR-041 · Mis marcas del día con origen y correcciones (2026-09-28)

**Contexto.** El panel del día de Mi asistencia (maqueta 2) muestra el origen
de cada marca ("Biométrico · Oficina La Paz", "Celular") y el historial de
correcciones. `/mi-asistencia` no los manda, y `/marcaciones/dia` es solo para
quien tiene `reportes.ver`. El usuario eligió agregar un endpoint.

**Decisión.** `GET /mi-asistencia/dia?fecha=YYYY-MM-DD`: autoservicio, solo
lectura, y el empleado sale de la sesión (cada uno ve lo suyo). Devuelve dos
listas:
- **Marcas del día:** hora (HH:MM:SS local), origen (biometrico, manual,
  movil o api), alias del equipo y sucursal. Las manuales traen el motivo y
  quién la agregó.
- **Cambios:** las marcas manuales que RRHH agregó o borró ese día, sacadas de
  la auditoría (`marca.crear_manual` y `marca.borrar_manual`), con quién,
  cuándo y el motivo.

No cambia `/mi-asistencia`, ni los cálculos, ni las rutas que ya existían.
La web cruza cada marca del turno con su origen por la hora exacta y guarda
cada día consultado mientras el panel está abierto.

## ADR-042 · Permisos v2: lista y detalle según maqueta, con la misma API (2026-09-29)

**Contexto.** Se pidió llevar /permisos y el detalle de una solicitud a
`maqueta-permisos.html` y `maqueta-permisos-detalle.html`, sin tocar el menú,
el encabezado, el backend, las rutas ni la API. El flujo sigue igual: el jefe
de área aprueba primero y RR.HH. después (ADR-010, ADR-024). El usuario pidió
adaptar la maqueta a lo que ya existe, sin sumar funciones.

**Decisión: la lista (/permisos).**
- **Pestañas:** Mis solicitudes (n), Por aprobar (n, en rojo si hay) e
  Historial.
  - La pestaña queda en la dirección (`?pestana=bandeja|historial`), así el
    detalle puede volver a ella.
- **Permisos / Vacaciones sigue siendo una pestaña:** el conmutador no filtra
  la lista, lleva a otra página (`/permisos/vacaciones`). No se agregaron los
  chips Todos / Vacaciones / Permisos de la maqueta.
- **Mis solicitudes, agrupadas:** En trámite, Aprobadas, Rechazadas y
  Canceladas, y solo aparecen los grupos con algo.
- **Cada fila muestra:**
  - el tipo con su ícono, las fechas en palabras ("6 – 18 sep 2026 · 13
    días") y el motivo;
  - los pasos reales: `pasosPermiso()`, la misma lógica de
    `PermisoCamino`;
  - "Con [jefe] hace X", "Con RR.HH. hace X" o "Aprobado el …", y la etiqueta
    de estado;
  - Imprimir (ícono de impresora), Ver y Cancelar (solo mientras está
    pendiente, como antes).
- **Tocar la fila** abre el detalle.
- **Por aprobar:** foto, qué pide, desde cuándo espera y "Te toca". Revisar
  abre el detalle. Aprobar y Rechazar (con motivo) siguen en la fila, como
  antes.
- **Historial:** el mismo componente, a todo el ancho.
- **Columna derecha:**
  - "Tus vacaciones" (`/vacaciones/mias`, la misma cuenta que la página de
    Vacaciones). "En trámite" son los días hábiles de lo pendiente, sacados
    de `/vacaciones/previa`.
  - "¿Cómo funciona?", con el nombre del jefe según `/permisos/cadena`.

**Decisión: el detalle (/permisos/:id).** Sigue siendo una página.
- **Barra:**
  - "← Permisos / Solicitud Nº X", que vuelve a la pestaña de origen.
  - Imprimir.
  - Menú ⋯ con Corregir y Cancelar solicitud.
  - Rechazar y Aprobar.
  - Las condiciones de cada acción son las de siempre, igual que las
    confirmaciones: Rechazar pide motivo; Aprobar y Cancelar no piden nada.
- **Encabezado:** tipo y duración, la etiqueta ("Esperando tu aprobación" si
  le toca al que mira), la persona con foto, área, sucursal e ID, y Desde →
  Hasta.
- **Recorrido horizontal:** sale de los hitos de siempre (Enviada → Jefe de
  área → RR.HH. → Permiso aprobado), con quién y cuándo. Mientras nadie
  resuelve la etapa de RR.HH., muestra todos sus nombres.
- **Motivo:** va como mensaje, con el detalle (tipo, fechas, días hábiles,
  sucursal) y un mini calendario. Los puntos naranjas marcan otras
  ausencias del área.
- **Columna derecha:** "Si la apruebas" y la conversación, con el mismo
  endpoint de mensajes. Enter envía.
- **Cancelada o rechazada:** un aviso arriba y los días tachados.
- **La impresora de la lista:** abre el detalle con `?imprimir=1`, que imprime la
  misma hoja y quita el parámetro.

**Datos que solo se muestran si la API los calcula bien** (sin cambiar la API):
- **Días hábiles y saldo antes → después:** `/vacaciones/previa` solo calcula
  para otra persona si el que mira gestiona vacaciones.
  - A un jefe le devolvería su propio saldo, así que al jefe no se le
    muestran.
  - Solo aplican a vacación y "a cuenta de vacación".
  - El saldo solo va mientras la solicitud está pendiente.
- **"También fuera esas fechas":** sale de `/agenda/ausencias` (ADR-025).
  Son permisos aprobados de la gente del que mira, filtrados al área de la
  persona. Un trabajador no tiene esa capa y no se muestra.

**Impresión:** la hoja (`.hoja-permiso`) queda como estaba, más:
- el logo;
- una página con nombre propio (`@page permiso`, tamaño `auto`), que sale en
  A4 o carta según la impresora, en vez del oficio de los reportes;
- en toda impresión se ocultan los avisos flotantes (`p-toast`) y el fondo
  gris.

También se corrige un error: una solicitud cancelada ya no imprime
"Rechazado" en el cuadro de trámite.

**Estilos:** están en `permisos-v2.css`, bajo `.permisos-v2`, con las
variables compartidas y la fuente de la app. El shell da pantalla completa a
`/permisos` y `/permisos/<nº>`. El formulario y Vacaciones mantienen su ancho.

## ADR-043 · Nueva solicitud de permiso v2 según maqueta, con la misma API (2026-09-29)

**Contexto.** Se pidió llevar /permisos/nuevo a `maqueta-permiso-nuevo.html`
sin tocar el backend, la API, las validaciones ni la cadena de aprobación.
El usuario reiteró: "No cambies nada de la API".

**Decisión.** Hay dos columnas: el formulario en 4 pasos y un resumen fijo a
la derecha, con "← Permisos / Nueva solicitud" arriba.
1. **¿Para quién es?**
   - RR.HH. (`permisos.gestionar`) usa el mismo listado de `/empleados`, con
     foto o iniciales y área, y al cambiar de persona se recargan su cadena,
     su saldo y las ausencias.
   - El resto ve solo su nombre y área, sin desplegable.
2. **Tipo:** los mismos 6 tipos, como tarjetas radio, con el nombre y el orden
   de la maqueta y una línea que dice qué descuentan. Vacación y "a cuenta"
   muestran el saldo (`/vacaciones/mias`, o `/vacaciones/:id` si RR.HH.
   eligió a otra persona).
3. **¿Qué días?:** un calendario del mes siempre visible.
   - **Elige un rango, no días sueltos:** la API guarda desde–hasta. El
     primer toque marca el día, el segundo cierra el rango y un tercero
     empieza de nuevo.
   - Etiquetas con × para quitar un extremo.
   - Se puede elegir cualquier día, como antes; los fines de semana van en
     gris claro.
   - "Es medio día" es el mismo campo, con la ayuda "cuenta como medio día
     solo si eliges un día", que es como lo cuenta el saldo.
   - El punto naranja sale de `/agenda/ausencias` (ADR-025), solo para quien
     tiene esa capa (jefe y RR.HH.).
4. **Motivo:** textarea grande, con ayuda y contador. No hay tope de
   caracteres, ni antes ni ahora; el mínimo sigue en 3.

**El resumen:**
- Muestra tipo, días, total (medio día = 0,5) y el efecto en vacaciones: la
  previa de siempre con días hábiles, saldo antes → después, período,
  bloqueos y avisos.
- Avisa quién más del área falta: con la capa de ausencias, o con los
  solapamientos de la previa.
- Muestra "Le va a llegar a" (jefe con nombre y cargo → RR.HH.), la nota de
  la falta, Enviar (el mismo `POST /permisos`) y Cancelar.
- **Alta directa:** si RR.HH. registra a otra persona, la API la crea ya
  aprobada (caso V1). El resumen lo dice en vez de mostrar una cadena por la
  que no va a pasar.

**Validaciones:** son las de antes (tipo, días, motivo de al menos 3, y los
bloqueos del saldo). Los errores van en rojo debajo de cada campo, y Enviar
queda deshabilitado hasta que todo esté completo.

**Celular:** el resumen va debajo y Enviar queda fijo abajo, sobre la barra
del menú.

**Lo que no se tomó de la maqueta:**
- **Mañana/Tarde:** el sistema no lo guarda.
- **Selección de días sueltos:** exigiría varias solicitudes o cambiar la API.

## ADR-044 · Hoja impresa del permiso según el formato de RRHH (2026-09-29)

**Contexto.** El usuario pasó `impresion-permiso.pdf`, el formato impreso que
quiere: encabezado en recuadros, secciones I–V, firmas, nota y pie. Pidió
aplicarlo con **texto fijo para la razón social y el código**, y sin cambiar
la API.

**Decisión.** La hoja (`.hoja-permiso`, solo en papel) se rehace así:
- **Letra:** Arial en negro, con barras grises en los títulos de sección.
- **Encabezado en tres recuadros:**
  - el logo;
  - "GEMMATEX TEXBOL S.R.L." y "DEPARTAMENTO DE RECURSOS HUMANOS", fijos,
    más el título;
  - Nº, "Código: RRHH-F-01" (fijo) y "Página: 1 de N".
- Fecha y hora de solicitud, y el recuadro de ESTADO.
- **I. Datos del trabajador:** nombre, Nº de registro, sucursal y área.
- **II. Detalle:**
  - tipo con su nombre formal;
  - desde y hasta con el día de la semana;
  - duración en número y letras ("4 (cuatro) días");
  - saldo de vacaciones.
- **III. Motivo**, más "Presentado por … el … a las …".
- **Rectificaciones de RR.HH.**, si hubo.
- **IV. Cuadro de trámite:** Enviada, Conforme, En revisión, Pendiente,
  Rechazado/Cancelado y **Aprobado**.
- **V. Firmas:** Solicitante, Jefe (el cargo abreviado: "Adm.") y Recursos
  Humanos. Las etapas pendientes quedan con la fecha en blanco para llenar a
  mano.
- La nota del reglamento y el pie con el Nº y la hora de impresión.

**Datos que el sistema no guarda:**
- **Saldo anterior/posterior:** es exacto mientras la solicitud está
  pendiente (la previa de siempre). Aprobada, se imprime "Al imprimir: X días
  (descontó N)", porque el saldo del momento de la aprobación no se guarda.
  Si quien imprime no puede ver el saldo (un jefe), va una raya.
- **"En nombre del trabajador":** el detalle no dice si quien la presentó es
  el mismo trabajador, así que se imprime solo "Presentado por".
- **"Página: 1 de N":** justo antes de imprimir (evento `beforeprint`) se
  mide una copia de la hoja al ancho útil de A4 contra el alto útil de carta.

**Página:** `@page permiso` con tamaño `auto`, que sale en A4 o carta; en
las dos entra en una hoja, con el pie abajo. Los estilos pasaron de
`styles.css` a `permisos-v2.css`, fuera de `@media print`, para poder medir
la copia.

## ADR-045 · Aprobar pide confirmación; el tipo de permiso vuelve a ser un desplegable (2026-09-29)

**Contexto.** Al revisar la nueva solicitud y el flujo de aprobación, el
usuario pidió dos cambios:
- que el tipo de permiso se elija "como lo hacíamos antes, como el de elegir
  al usuario";
- que al aprobar salga un modal de confirmación.

**Decisión.**
- **Tipo de permiso (nueva solicitud):** es un desplegable igual al de la
  persona, con el ícono del tipo elegido. En la lista, cada tipo muestra su
  línea de qué descuenta, y debajo del campo queda la del tipo elegido.
  Reemplaza las tarjetas de ADR-043; los tipos y el campo son los mismos.
- **Confirmar al aprobar:** en el detalle y en "Por aprobar", Aprobar abre un
  modal con el resumen antes de llamar a la API.
  - Muestra quién, qué, fechas y días, y el motivo.
  - En el detalle suma el saldo antes → después, si se puede calcular, y
    quién más del área falta.
  - Dice qué pasa después: en la etapa del jefe "pasa a RR.HH."; en la de
    RR.HH., o sin etapa 1, "queda aprobada", y si es vacación "se descuenta
    del saldo". Es el mismo criterio que la API.
  - "Volver" cierra sin aprobar.
  - El endpoint y la lógica de aprobación no cambian.

## ADR-046 · Integración con ERPNext: un solo código, quién manda en cada dato (2026-09-29)

**Contexto.** Terminado el frontend v2, el usuario quiere dos versiones: una
**con ERPNext** y otra **independiente**. Se revisaron los datos reales de los
dos lados (`19_INTEGRACION_ERPNEXT.md` §9):
- `gemmatex-dev` tiene los 48 empleados activos con sus datos reales, pero sin
  ID de biométrico.
- Nuestro PIN se repite entre sucursales, y una persona puede tener varias
  fichas.
- No hay ningún dato común entre los dos sistemas.

**Decisión.**
- **Un solo código,** en este repositorio: el módulo ERPNext es opcional y
  está apagado por defecto. Apagado, la app no llama a ERPNext. Se trabaja en
  la rama `feat/erpnext`; el tag `antes-de-erpnext` marca la versión
  independiente, y cada fase se mergea a `master` con el módulo apagado.
- **Quién manda:**
  - **El ERP,** en los datos de la persona: nombre completo, cargo, fecha de
    ingreso y baja.
  - **Nuestra app,** en la asistencia (PIN, sucursal, horario, organigrama,
    marcas y el cálculo del día), los permisos con sus aprobaciones y el
    **saldo de vacaciones** según la ley boliviana. Este usa la fecha de
    ingreso del ERP.
- **Vínculo:** nuestra app guarda qué ficha corresponde a qué `HR-EMP-…`, en
  una tabla propia. Varias fichas pueden apuntar a la misma persona. Se arma
  con propuestas por nombre, desempatadas por sucursal, y confirmación de
  RRHH. No se usa el PIN como clave.
- **Qué viaja al ERP:**
  - **las marcas,** como registro, desde siempre: `Employee Checkin` sin
    cálculo, con el código `HR-EMP`;
  - **el día calculado,** que saltea los días con licencia;
  - **los permisos aprobados,** como `Leave Application`. Licencia médica y
    "otro" son con goce.
  - Los usuarios (cuentas) no se sincronizan.
- **La compañía del ERP es configurable.** "GEMMATEX (Demo)" es la de
  desarrollo.

**Consecuencias.**
- **Al tomar la fecha de ingreso del ERP, los saldos de vacaciones cambian.**
  Todavía no hay producción, así que no hay saldos reales que cuidar.
- **El orden importa:** la licencia se manda antes que el día calculado,
  porque el ERP crea la asistencia de la licencia y rechaza una licencia sobre
  un día "Presente".
- **Quedan abiertas:** dónde vivirá ERPNext en producción, la planilla y la
  copia de saldos de vacaciones en el ERP.

## ADR-047 · ERPNext fase 1: conexión, emparejar personas y datos desde el ERP (2026-09-29)

**Contexto.** Primera fase de la integración (ADR-046). El usuario pidió que
"Mi perfil" muestre los datos reales que tiene el ERP, y acordó un reparto:
- **Lo laboral, el sueldo, el banco, el nombre, el nacimiento y el género**
  se editan solo en el ERP.
- **El contacto** se edita en la app (más adelante se guardará en el ERP).
- **El carnet y la foto** son de la app.

**Decisión.**
- **Módulo `integraciones`** (API) y la pestaña **Configuración →
  Integraciones**, con el permiso nuevo `integraciones.gestionar` (solo admin
  de fábrica). **En el ERP solo se lee.**
- **Conexión:**
  - La dirección y la clave van en variables del servidor (`ERP_URL`,
    `ERP_API_KEY`, `ERP_API_SECRET`, `ERP_COMPANIA`), nunca en la base ni en
    la pantalla.
  - La clave es de un usuario del ERP con rol de RRHH, no System Manager.
  - La pantalla muestra si están cargadas, deja elegir la compañía, prender o
    apagar, y "Probar conexión".
- **Emparejar:**
  - Tabla `erp_vinculo`: ficha → `HR-EMP-…`, o "no va al ERP". Varias fichas
    pueden ir a la misma persona.
  - Las sugerencias salen del cruce de nombres de `libs/domain`
    (`sugerirVinculos`, con pruebas): tolera errores de tipeo y nombres
    pegados, y desempata por descarte. RRHH las confirma una por una o todas
    juntas.
  - Todo queda en auditoría.
- **Datos de la persona:** primero una vista previa y después "Aplicar".
  - **Manda el ERP cuando tiene el dato:** nombres y apellidos, nacimiento,
    género, correo corporativo, ingreso, salario básico, tipo de contrato,
    banco y número de cuenta.
    - El nombre completo viene todo junto en el ERP: se separa con
      `separarNombre` (las dos últimas partes son los apellidos y las
      partículas van con el apellido).
    - Esos campos quedan anotados en `erp_vinculo.campos_erp`, con candado.
  - **El contacto** (teléfono, correo personal, dirección, estado civil,
    contacto de emergencia) solo se completa si en la ficha está vacío.
  - **Una baja** en el ERP (Left o Inactive) desactiva la ficha y reacomoda
    los roles, como una baja a mano. Nunca reactiva.
  - **El cargo no se aplica en bloque:** en la app arma el organigrama (de él
    salen el jefe, quién aprueba y los roles, ADR-024). Se aplica persona por
    persona, con un aviso.
  - Al cambiar la fecha de ingreso, el saldo de vacaciones se recalcula solo.
- **Candado en la ficha:** con la integración prendida, los campos
  anotados se ven con candado y el guardado los ignora aunque alguien los
  mande. Apagada, la ficha es editable como siempre.

**Verificado en el entorno 8083 contra `gemmatex-dev`:**
- Emparejamiento: 46 de 47 activas por sugerencia; "Gerente General" queda
  como "no va".
- Datos: 304 aplicados a 55 fichas; el saldo recalculado.
- Cargo: aplicado persona por persona.
- Candados en Mi perfil; sin acceso para no-admin; apagada, todo editable.
- Resultado: 22/22 pruebas con Playwright y 14 pruebas unitarias nuevas.

**Pendiente:**
- **Cargo:** ¿el organigrama adopta los cargos del ERP? Hoy difieren en 33
  de 43 personas, la mayoría porque la ficha no tenía cargo.
- **Fase 1b:** que el contacto editado en la app se guarde en el ERP.
- **Automático:** que la actualización corra sola (hoy es con botón).

## ADR-048 · ERPNext fase 1b: el contacto hacia el ERP y la actualización automática (2026-09-30)

**Contexto.** En la fase 1 (ADR-047) quedó acordado que el contacto se edita
en la app y "más adelante se guarda en el ERP", y que traer los datos del ERP
era solo con botón. Es la primera vez que la app escribe en el ERP.

**Decisión.**
- **Cola de envíos (`erp_envio`):** todo lo que la app escribe en el ERP pasa
  por una cola en la base. Guardar en la app nunca espera al ERP ni falla si
  el ERP no responde.
  - Una fila por cosa a mandar (`contacto:HR-EMP-00006`) con la última
    versión de los datos. Si alguien la cambia mientras viaja, sube la
    versión y se vuelve a mandar.
  - Un trabajador en la API la revisa cada 30 segundos, y enseguida después
    de anotar algo.
  - Si el ERP no responde (red, 5xx, clave), reintenta a los 1, 5, 15, 60,
    180, 360 y 720 minutos; después queda en error.
  - Si el ERP rechaza el dato (4xx: validación, no existe), queda en error
    al primer intento, con el motivo que da el ERP.
  - Con la integración apagada no se anota ni se manda nada.
- **Qué se escribe en el ERP:** solo el contacto del empleado vinculado,
  7 campos: `cell_number`, `personal_email`, `current_address`,
  `marital_status`, `person_to_be_contacted`, `relation` y
  `emergency_phone_number`.
  - El cliente tiene la lista cerrada: nunca manda `custom_gx_*`, el usuario
    ni otro campo.
  - Antes de escribir lee lo que tiene el ERP y manda solo lo distinto. No
    cuentan como distintos las mayúsculas, las tildes, los espacios ni el
    +591 de un teléfono.
  - Un dato vacío en la app no borra el del ERP. Tampoco se mandan un
    teléfono que el ERP no acepta ni "Unión libre", que no existe en el ERP.
- **Cuándo se anota:** al guardar la ficha (Mi perfil o RRHH) con algún dato
  de contacto, y al "Aplicar" en Integraciones cuando la vista previa muestra
  contacto distinto ("Va al ERP").
- **Actualización automática (opcional):** una casilla en Integraciones.
  Prendida, al arrancar la API y cada 15 minutos se hace lo mismo que
  "Aplicar a todas", pero sin cargos y sin contacto hacia el ERP, para no
  pisar lo que alguien cambie allá. Queda en auditoría sin usuario
  (sistema), y la pantalla muestra la última.
- **Pantalla:** la sección 2 pasa a "Datos de la persona" (los dos
  sentidos). La nueva sección 3, "Envíos al ERP", muestra lo que está en cola,
  los errores con su motivo (con "Reintentar") y los últimos enviados.

**Verificado:**
- **33/33 con Playwright en 8083**, contra un intermediario de prueba: lee del
  ERP real y se queda con las escrituras en memoria.
  - Mi perfil → el ERP recibe solo el teléfono.
  - Apagada no se manda nada.
  - "Aplicar" lo manda.
  - Los errores se ven y se reintentan.
  - La actualización automática corre al arrancar.
  - 10 pruebas unitarias nuevas.
- **Contra el ERP real,** el cambio queda en error: el ERP no lo acepta porque
  al empleado le falta el género. El ERP no cambió.

**Consecuencias.**
- **Género obligatorio:** en Frappe HR el género es obligatorio, y los 56
  empleados de `gemmatex-dev` no lo tienen (a 8 les falta además la fecha de
  nacimiento o de ingreso). El ERP rechaza cualquier cambio en esas fichas
  hasta que RRHH lo complete allá. La vista previa lo avisa y "Envíos al ERP"
  muestra el motivo.
- **Arreglo aparte (`fix(fichas)`):** Mi perfil no guardaba en ninguna ficha
  con salario. La API devolvía el salario como texto y no lo aceptaba de
  vuelta. Pasa también en `master`.

## ADR-049 · ERPNext fase 2: las marcas al ERP, desde siempre (2026-09-30)

**Contexto.** Decisión 5 de ADR-046: las marcas van al ERP **solo como
registro** (Employee Checkin), con el código `HR-EMP` y **todo el historial**.
El día lo sigue calculando nuestro motor. Las marcas entran por el receptor
(otra app) o a mano, nunca se editan y se borran de verdad: las manuales al
borrarlas y todas las de un equipo al eliminarlo.

**Decisión.**
- **Comparar, no avisar:** no hay aviso por marca (el receptor no conoce el
  ERP). Un trabajador de la API compara cada 30 segundos las marcas con la
  tabla **`erp_marca`**, que dice qué marca es qué registro del ERP. La tabla
  no tiene FK a `marcacion`, a propósito: si la marca se borra, la fila queda
  para sacarla también del ERP.
  - **Marca de una ficha vinculada sin fila** → se manda. Es lo mismo para el
    historial y para las nuevas: de la más vieja a la más nueva, en tandas de
    100 (`frappe.client.insert_many`). Si queda más, sigue enseguida.
  - **Fila sin marca (se borró), o de una ficha que ya no va a esa persona
    (se cambió o quitó el vínculo)** → se saca del ERP. Primero se saca y
    después se manda, así una ficha que cambió de persona nunca queda en las
    dos.
- **Cada marca en el ERP:**
  - `employee` = el `HR-EMP` del vínculo;
  - `time` = la hora de La Paz, en la zona de la empresa, sin zona, como la
    guarda el ERP;
  - `device_id` = sucursal y equipo ("LPZ · Puerta principal", o
    "LPZ · manual");
  - `skip_auto_attendance` = 1;
  - **sin tipo entrada/salida:** la app no lo sabe de verdad (el `status` del
    equipo es una pista), y el día lo calcula el motor.
- **Errores:**
  - **El ERP no responde:** el trabajador se pausa 1, 5, 15 y 60 minutos, y
    la pantalla lo muestra.
  - **El ERP rechaza una tanda:** no guarda ninguna, así que se manda de a
    una para saber cuál falló. Si ya existía (una respuesta que se perdió, u
    otra ficha de la misma persona a la misma hora), se usa esa y no se
    duplica. Si no, queda en error con el motivo, sin reintentar sola.
  - "Reintentar" las vuelve a poner en camino.
- **Opcional, aparte del resto:** una casilla "Mandar las marcas al ERP"
  (ajuste `marcas`), con confirmación que dice cuántas van. Apagada, o con la
  integración apagada, no se manda ni se saca nada. Al prenderla, se ponen
  al día.
- **Pantalla:**
  - sección "3 · Marcas al ERP": cuántas hay, cuántas están en el ERP, cuántas
    faltan, cuántas sacar, los errores por motivo y el avance;
  - cambiar o quitar el vínculo de una ficha con marcas en el ERP avisa
    cuántas se mueven;
  - la cola del contacto pasa a "4 · Envíos del contacto".

**Verificado en 8083 contra `gemmatex-dev`:**
- **El historial completo** llegó en 222 segundos: 26 062 marcas de 44
  personas, sin errores ni repetidos.
- **Una marca nueva** llega en menos de un minuto, y al borrarla se saca.
- **Una respuesta perdida** no duplica.
- **Cambiar el vínculo** mueve las marcas.
- **Apagado** no manda nada, y al prender se pone al día.
- **Pruebas:** 33 comprobaciones con Playwright y 5 pruebas unitarias nuevas.
- El detalle está en `22_BITACORA_ERPNEXT.md`, fase 2.

**Consecuencias.**
- **El ERP de desarrollo tiene ahora las marcas de la integración,** con el
  usuario de integración como dueño: se pueden filtrar y borrar todas juntas.
- **Producción empieza de cero:** vínculos, clave, datos obligatorios y
  marcas se repiten allá (`23_ERPNEXT_PRODUCCION.md`).
- **El ERP rechaza marcas de empleados "Inactive"** (no las de "Left"). Si
  aparecen, quedan en error con ese motivo.

## ADR-050 · ERPNext fase 3: el día calculado al ERP (2026-09-30)

**Contexto.** Decisión 6 de ADR-046: el día lo calcula **nuestro motor**, y
el ERP recibe el resultado. El motor no guarda los días: los calcula cuando
se piden (`ReportesService.construir`, el mismo de los reportes). La tabla
`jornada_calculada` existe, pero está vacía y nada la usa. En el ERP, la
asistencia (Attendance) se confirma, y una confirmada no se edita: se anula.
El usuario de integración puede confirmar y anular, pero no "enmendar".

**Decisión.**
- **Comparar, como con las marcas:** cada 5 minutos, y un minuto y medio
  después de arrancar, el trabajador corre el motor para las fichas
  vinculadas y activas. El cálculo tarda unos 1,5 segundos para todo el
  historial de dev. Compara el resultado con **`erp_asistencia`**, una fila
  por persona del ERP y día, con la "huella" de lo mandado.
- **Qué va, por día:**
  - **Present** si tiene marcas: entrada y salida de la jornada (o la primera
    y la última marca), horas trabajadas, `late_entry` si hubo retraso y
    `early_exit` si salió temprano. En un turno nocturno, la salida es del
    día siguiente.
  - **Absent** si era laborable y no tiene marcas.
  - **No van:**
    - los días de descanso y los feriados sin marcas (los cubre la lista de
      feriados del ERP);
    - **los días con permiso aprobado,** que los marcará la licencia (fase 4:
      el ERP rechaza una licencia sobre un día que ya tiene asistencia);
    - los días anteriores a la fecha de ingreso del ERP (el ERP los
      rechaza).
- **Desde y hasta:**
  - **Desde:** la primera marca de cada ficha. Antes, el sistema no la
    registraba y todo saldría ausente.
  - **Hasta:** ayer, porque hoy no terminó. Además, nunca después del día
    anterior a la última marca recibida por la empresa: si el receptor deja
    de recibir, los días sin datos esperan en lugar de llegar al ERP como
    faltas de todos.
- **Varias fichas de una persona:** un solo día en el ERP. Un permiso en
  cualquiera de ellas cubre el día. Si trabajó en alguna, está presente (la
  primera entrada, la última salida y la suma de horas); si no, ausente.
- **Cambios:**
  - **Un día que cambió** (una marca tardía, una marca manual, otro
    horario) se anula en el ERP y se manda de nuevo.
  - **Un día que ya no va** (se aprobó un permiso, se quitó el vínculo) se
    anula.
  - **Las fichas dadas de baja** dejan de calcularse, y lo ya mandado queda.
  - **Las anuladas** quedan en el ERP como historial.
- **Errores, como en las marcas:**
  - si el ERP no responde, pausa;
  - si rechaza una tanda (de 50), se manda de a una para saber cuál falló;
  - si el día ya tenía una asistencia de la app (una respuesta que se
    perdió), se anula y se manda de nuevo;
  - si la tiene de otra persona (alguien la cargó a mano en el ERP), queda
    en error con ese motivo.
- **Opcional, aparte:** la casilla "Mandar el día calculado al ERP"
  (ajuste `asistencia`). Antes de prenderla, "Calcular" muestra cuántos días
  van y por qué no van los demás, sin mandar nada.
- **Pantalla:** la sección "4 · Días al ERP" muestra el cálculo, el avance y
  los errores por motivo. La cola del contacto pasa a "5 · Envíos del
  contacto".

**Verificado en 8083 contra `gemmatex-dev` (23/23 con Playwright, 11 pruebas
unitarias nuevas):**
- **El historial:** 9427 asistencias confirmadas (7566 presentes y 1861
  ausentes) de 44 personas, en 45 segundos, sin errores ni duplicados.
- **Muestras al azar:** iguales en el ERP.
- **Cambios:** un día que cambia se anula y se reemplaza; un permiso aprobado
  anula el día.
- **Errores:** una respuesta perdida no duplica.
- **En la bitácora,** fase 3.

**Consecuencias.**
- **Equipos sin conexión:** un equipo sin conexión deja días sin marcas que
  el motor cuenta como faltas, y van al ERP como Absent. Se arregla en el
  origen (recuperar marcas o cargar permisos), y la app reemplaza los días
  sola.
- **Los días con permiso quedan vacíos en el ERP** hasta la fase 4.
- **La tabla `jornada_calculada` sigue sin usarse:** el registro de lo
  mandado vive en `erp_asistencia`.

## ADR-051 · ERPNext fase 4: los permisos aprobados como licencias (2026-09-30)

**Contexto.**
- **Decisión 7 de ADR-046:** el flujo de permisos sigue en la app, y **solo
  los aprobados** viajan al ERP, como Leave Application. Licencia médica y
  "otro" son con goce.
- **Decisión 9:** el saldo de vacaciones lo lleva la app.
- **El ERP venía vacío:** sin tipos de licencia en español ni listas de
  feriados. Con el aprobador obligatorio, confirma los correos al trabajador,
  y al aprobar una licencia crea la asistencia de esos días. Rechaza la
  licencia si alguno de esos días ya tiene asistencia "Present", o si todos
  sus días son libres o feriados.
- **En la app,** un permiso aprobado se puede anular o corregir (fechas,
  tipo).

**Decisión.**
- **La app prepara el ERP** en cada vuelta, sin tocar lo que ya está bien:
  - **5 tipos de licencia en español:** Vacación (también "a cuenta de
    vacación"), Permiso con goce, Permiso sin goce, Licencia médica y Otro
    permiso. Los con goce permiten saldo negativo, porque el saldo lo lleva
    la app. Sin goce es `is_lwp`. Ninguno cuenta feriados.
  - **Listas de feriados por año** ("Lunes a sábado 2026", "Lunes a viernes
    2026"): los días libres más los feriados de la app, que es la dueña. Si
    cambian en la app, la lista se actualiza.
  - **A quién le toca cada lista:** a la compañía, lunes a sábado; a quien no
    trabaja los sábados según su horario en la app (se mira la última semana
    con el motor), lunes a viernes. Se asigna con "Holiday List Assignment",
    sin tocar la ficha del empleado.
- **Cada permiso aprobado de una ficha vinculada va como licencia aprobada y
  confirmada:**
  - tipo, fechas y medio día (`half_day_date` = el día);
  - el aprobador es el usuario de integración;
  - la fecha es la de la aprobación en la app;
  - **sin correos** (`follow_via_email = 0`).
- **Primero se liberan los días:** antes de mandar una licencia se anulan las
  asistencias que la app mandó en esos días (fase 3). Las dos fases trabajan
  con el mismo candado. Esos días ya no vuelven por la fase 3, porque tienen
  permiso.
- **Comparar, como en las fases 2 y 3:** cada 5 minutos, contra
  **`erp_permiso`** (sin FK a `permiso`).
  - **Un permiso anulado, borrado, o de una ficha que ya no va a esa
    persona:** se anula la licencia. El ERP anula las asistencias "On Leave"
    que creó, y la fase 3 vuelve a mandar esos días.
  - **Un permiso corregido** (fechas, tipo o medio día): se anula y se manda
    de nuevo.
- **Un permiso que cae entero en días libres o feriados no va:** queda como
  "no va", con el motivo, sin llamar al ERP. Se ve aparte y no como error.
- **Errores, como en las otras fases:**
  - si ya había una licencia de la app (una respuesta que se perdió), se
    anula y se manda de nuevo;
  - si el ERP la rechaza por otra cosa, queda en error con el motivo.
- **Pantalla:** la casilla "Mandar los permisos aprobados al ERP", con
  confirmación. La sección "5 · Permisos al ERP" muestra cuántos van, la
  preparación, la correspondencia de tipos y los errores. La cola del
  contacto pasa a "6".

**Verificado en 8083 contra `gemmatex-dev`:**
- **Los 23 permisos aprobados:** 22 licencias (10 de vacación, 9 con goce, 2
  sin goce, 1 médica, 2 de medio día). El que faltaba, una vacación en
  domingo, "no va".
- **Asistencias:** el ERP creó 55 días "On Leave" y 2 "Half Day".
- **Un permiso nuevo sobre un día con asistencia** anula la asistencia de la
  app y queda "On Leave". Al anular el permiso, la licencia se anula y el día
  vuelve como "Present".
- **Sin correos ni avisos** en el ERP.
- **Pruebas:** 25 comprobaciones con Playwright (los 2 fallos eran de la
  comparación de la prueba; se verificó aparte que las 22 coinciden) y 9
  pruebas unitarias.

**Consecuencias.**
- **La copia de saldos (fase 4b) sigue sin hacer:** el ERP registra las
  licencias, pero su saldo de licencias no es el de la app.
- **Producción necesita lo mismo:** tipos, listas y asignaciones. La app los
  crea sola al prender la casilla (`23_ERPNEXT_PRODUCCION.md`).

## ADR-052 · El cargo del ERP es el real, y mueve el organigrama (2026-09-30)

**Contexto.**
- **Qué decía ADR-047:** el cargo del ERP no se aplicaba en bloque, porque
  en la app arma el organigrama (el jefe, quién aprueba los permisos y los
  roles, ADR-024). Se aplicaba persona por persona.
- **La pregunta abierta:** si el organigrama adoptaba los cargos del ERP. En
  dev, 30 de 46 fichas vinculadas no tenían cargo en la app y 5 lo tenían
  distinto.
- **Lo que decidió el usuario (2026-09-30):** "El del ERP es el real, y hay
  que actualizar a lo nuestro".
- **Lo que mostró la revisión:** en 44 de 46 casos, el cargo del ERP ya existe
  en el catálogo del organigrama con el mismo nombre. Otro difiere solo en
  mayúsculas y tildes, y uno no tiene cargo en el ERP.

**Decisión.**
- **El cargo es un dato del ERP,** como el nombre o el ingreso. Se aplica
  con "Aplicar" y con la actualización automática, y queda con candado en la
  ficha.
- **Se busca en el catálogo del organigrama** sin mayúsculas, tildes ni
  espacios de más (`cargoDelCatalogo`), y se guarda con el nombre del
  catálogo.
  - **Si no está,** no se aplica: la vista previa dice "no está en el
    organigrama: agregarlo en Cargos".
- **Aplicarlo es lo mismo que moverlo en el organigrama:** la persona pasa al
  área del cargo, y al final se recalculan los roles una vez. La lógica de
  "asignar cargo" pasó del controlador de gestión a
  `AreasService.asignarCargo`, que usan los dos. La vista previa muestra el
  cambio de área, y la respuesta dice qué roles cambiaron.
- **Un cargo que vino del ERP no se cambia a mano** con la integración
  prendida: ni en el organigrama (arrastrar), ni en "Cargos → personas", ni
  en la ficha. La API responde "El cargo de X viene del ERP (HR-EMP-…): se
  cambia allá". En "Cargos → personas" no se cambia ninguna si alguna es del
  ERP, para que no quede a medias.
- **Sale el botón "Cambiar cargo"** de a una persona, junto con su ruta.

**Verificado en 8083 contra `gemmatex-dev`:**
- **34 cargos aplicados:** 29 fichas sin cargo y 5 distintos. 31 personas
  cambiaron de área.
- **Roles:** 7 personas pasaron a jefe y Victor Manuel dejó de serlo ("Jefe
  de Administración y Finanzas" → "Contador Interno").
- **Candado:** las 45 fichas con cargo en el ERP quedaron con el cargo del
  catálogo, su área y el candado.
- **Cambios a mano:** el organigrama y "Cargos → personas" responden 400. Al
  apagar la integración, el cargo vuelve a ser editable.
- **Pruebas:** 15 comprobaciones con Playwright y 2 pruebas unitarias.

**Consecuencias.**
- **El organigrama lo decide el ERP** para las personas vinculadas. Si un
  cargo está mal, se corrige en el ERP.
- **"Jefe de Administración y Finanzas" quedó vacante en dev:** la cadena
  salta al cargo de arriba.
- **En producción hay que revisar antes quién pasa a jefe y quién deja de
  serlo** (`23_ERPNEXT_PRODUCCION.md`).

## ADR-053 · Sueldo, aportes y otros datos del ERP en la ficha (2026-09-30)

> Cambiado por ADR-055: el sueldo se lee del ERP al momento y no se guarda;
> lo ven la persona y el admin. Los "otros datos" ya no se traen.

**Contexto.**
- **Lo que pidió el usuario:** traer a la app, "ordenados", los aportes y
  demás datos que tiene el ERP.
- **Lo que tiene la ficha del ERP** (`custom_gx_*` de la app propia
  `gemmatex_inventory`):
  - salario básico y bono de antigüedad;
  - 6 aportes con porcentaje y una casilla "aplica". Del trabajador:
    solidario 0,5 % y AFP 12,21 %. Del empleador: caja de salud 10 %,
    pro-vivienda 2 %, fondo solidario 3 % y riesgos 1,71 %;
  - sucursal principal, código de área, si vende o cobra, otros teléfonos,
    SIP, si la ficha está pendiente, observaciones de carga, notas de
    "Kardex RRHH" y el motivo de la baja.
- **La app propia calcula** una planilla de referencia
  (`worker_details.totals`).

**Decisión.**
- **Se traen como están, solo para mostrar.** Se cambian en el ERP.
  - Se guardan en `erp_vinculo.datos_erp` (JSON) cada vez que se aplican los
    datos del ERP, a mano o solos.
  - Van ordenados en "planilla" y "otros".
- **El cálculo es el mismo del ERP** (`planillaDesdeErp`):
  - total ganado = básico + bono;
  - cada aporte que aplica = total × %, al centavo;
  - líquido referencial = total − aportes del trabajador;
  - si el ERP no tiene porcentaje, se usa el de ley.
- **La ficha (Mi perfil y RRHH) muestra dos tarjetas:**
  - **"Sueldo y aportes"**, del trabajador y del empleador, con totales y el
    líquido. Si el ERP no tiene salario, lo dice con palabras;
  - **"Otros datos del ERP".**
- **Las ve quien ve la ficha:** el trabajador la suya, RRHH todas. Es el
  mismo alcance del salario básico.
- **Es un componente aparte (`app-datos-erp`)** para que lo use el kardex.

**Verificado en 8083:**
- **Lo guardado:** las 46 fichas vinculadas tienen sus datos del ERP.
- **La ficha** muestra las dos tarjetas con la integración prendida, y
  ninguna apagada.
- **El cálculo,** con 5 pruebas unitarias contra los números del ERP.

**Consecuencias.**
- **En `gemmatex-dev` casi no hay sueldos:** solo 1 de 56 empleados tiene
  salario cargado (y no tiene ficha en la app). Ninguno tiene bono ni
  aportes habilitados.
- **Los montos salen cuando RRHH los cargue en el ERP.** Hasta entonces, la
  tarjeta lo dice.

## ADR-054 · Kardex del trabajador y legajo digital (2026-09-30)

> Cambiado por ADR-055: el legajo con archivos se quitó; queda "tiene / no
> tiene" de cada documento. El kardex ya no muestra carnet ni contrato, y el
> sueldo sale solo para el admin.

**Contexto.**
- **Lo que pidió el usuario:** "Para gestión documental también. Un kardex
  para toma de decisiones".
- **Lo que había:**
  - la información de una persona estaba repartida en la ficha, Reportes,
    vacaciones, permisos y la auditoría;
  - "Documentos" (ADR-030) es la biblioteca de la empresa, no los papeles de
    cada persona;
  - los campos `fotoCiUrl` y `documentosUrl` de la ficha no se usaban;
  - el ERP tiene un campo "Kardex RRHH" de texto libre, vacío en los 56.

**Decisión.**
- **Kardex** (`/empleados/:id/kardex`, permiso nuevo `kardex.ver`, de fábrica
  para RRHH y admin). Junta en una página, sin reglas nuevas, lo que la app
  ya calcula:
  - **cabecera:**
    - nombre completo, cargo, área, sucursal y estado;
    - ingreso con antigüedad (al fin de mes, 31 de enero + 1 mes = 28 de
      febrero) y contrato;
    - a quién reporta y quién aprueba sus permisos (el organigrama);
    - usuario, vínculo con el ERP, carnet y nacimiento;
  - **asistencia del período** (por defecto los últimos 12 meses), con el
    motor de los reportes (`ReportesService.construir`, también para fichas
    dadas de baja):
    - asistencia % = días con marca / (días con marca + faltas);
    - puntualidad % = días sin retraso / días con marca;
    - salidas tempranas, horas y extras;
  - **mes a mes:** una llamada al motor por mes, así los números son los de
    Reportes;
  - **vacaciones:** saldo, gestiones y alertas (`VacacionesService.detalleDe`,
    el detalle sin el control de acceso de la pantalla de vacaciones);
  - **permisos** del período y los que esperan aprobación;
  - **sueldo y aportes del ERP** (ADR-053) si hay integración; si no, el
    salario de la ficha;
  - **legajo;**
  - **historial:** la auditoría de la persona (cargo, rol, ficha, datos del
    ERP, marcas a mano, permisos y legajo), en palabras;
  - **imprimir:** los botones no salen en papel.
- **Legajo digital** (tabla `documento_empleado`): los documentos de cada
  persona.
  - **Qué se guarda:** categoría (contrato, carnet, hoja de vida, título,
    certificado, memorándum, evaluación, baja u otro), título, nota, fecha
    del documento y vencimiento. El archivo va en la base: PDF, JPG, PNG o
    WebP, hasta 10 MB, y el PDF se revisa por su cabecera.
  - **Quién hace qué:** RRHH (`fichas.gestionar`) sube, edita y archiva. No
    se borra. La persona ve el suyo, y quien tiene `kardex.ver` ve todos.
  - **Vencimientos:** se marcan "vencido" o "por vencer" (30 días).
  - Está en la ficha (Mi perfil y RRHH) y en el kardex. Todo queda en
    auditoría (`legajo.subir`, `legajo.editar`, `legajo.archivar`).
- **Enlaces:** "Kardex" en la lista de Empleados y "Ver kardex" en la ficha de
  RRHH, para quien tiene el permiso.
- **Un detalle de paso:** asignar el mismo cargo y la misma área ya no deja
  una línea de auditoría vacía.

**Verificado en 8083 (24/24 con Playwright, 8 pruebas unitarias):**
- **Cómo se llega:** desde Empleados.
- **Los números:** faltas y retrasos iguales a los de Reportes, y la suma de
  los meses da el total.
- **El historial** muestra el cargo que vino del ERP.
- **El legajo:** se sube por la API y por la pantalla; el PDF falso y la
  categoría desconocida se rechazan; se abre el archivo; "por vencer";
  archivar y recuperar.
- **El período** "Este año" y la impresión sin botones.
- **El trabajador** no ve el kardex, ve su legajo solo para mirar, no ve el de
  otro y no puede subir.

**Consecuencias.**
- **Funciona sin el ERP:** el kardex y el legajo son de la app. Con la
  integración suma la tarjeta de sueldo y aportes.
- **No se mandan al ERP:** los documentos del legajo no se adjuntan a la
  ficha del ERP. Queda como opción, si se quiere todo allá.
- **Un jefe no ve el kardex de su gente** salvo que el admin le dé
  `kardex.ver`, que alcanza a toda la empresa.

## ADR-055 · Lo sensible queda en el ERP, y cada uno ve solo lo suyo (2026-10-01)

**Contexto.**
- **Lo que pidió el usuario**, por seguridad de la información:
  - "Algo de seguridad para no tener todos los datos acá";
  - de los documentos, "solo mostrar si tiene o no tiene";
  - el sueldo: "solo el usuario que vea de el usuario. Salvo
    administradores"; en el kardex y la ficha de otros, "Solo
    administradores. Nadie más";
  - la brecha salarial: "Quitemos esta parte";
  - "no debe pasar que a Antonio por error le muestre datos de otro
    cliente. Asegurémonos de eso".
- **Lo que había:**
  - la app copiaba del ERP carnet, género, estado civil, contrato, salario y
    banco, y guardaba en `erp_vinculo.datos_erp` una copia de sueldo,
    aportes y otros datos (ADR-053);
  - el legajo (ADR-054) guardaba los archivos en la base de la app;
  - una revisión de seguridad encontró:
    - la agenda le mostraba a cualquier trabajador el tipo de permiso de sus
      compañeros;
    - aprobar o rechazar decía el estado de un permiso ajeno;
    - un permiso se podía crear para un empleado de otra empresa;
    - varias pantallas de administración aceptaban ids de otra empresa;
    - el token del calendario ICS quedaba en los logs.

**Decisión.** Cuatro niveles de datos:
1. **La app guarda** lo que necesita para la asistencia y el organigrama:
   nombre, sucursal y PIN, cargo, área y jefe, ingreso, estado, correo
   corporativo, teléfono, contacto de emergencia, nacimiento (cumpleaños) y
   foto.
2. **Se lee del ERP al momento y no se guarda:** el sueldo y los aportes
   (`GET /mi-ficha/sueldo`, `GET /empleados/:id/sueldo`).
   - Los ven la persona (el suyo) y el admin; nadie más.
   - Cuando el admin mira un sueldo ajeno queda `sueldo.ver` en la
     auditoría.
3. **Documentos del expediente: tiene / no tiene.** Son los 20 requisitos
   del kardex del ERP (FORM_RRHH_007).
   - Con la integración se lee del ERP al momento solo el estado de cada
     uno; ni notas, ni garante, ni historiales.
   - Sin ella, RRHH los marca en la app (tabla `empleado_requisito`).
   - Los archivos no están en la app.
4. **Solo en el ERP:** carnet, género, estado civil, correo personal,
   dirección, contrato, salario, banco, cuenta y titular
   (`CAMPOS_SOLO_EN_EL_ERP`), y todo lo demás de la ficha del ERP (garante,
   historiales, pedidos de correo a Sistemas).
   - Con el ERP conectado, la ficha no los muestra ni los guarda.
   - "Datos de la persona → Aplicar" los borra de la app. La auditoría
     anota solo qué campos se borraron, no el valor.
   - **Corrección del 2026-10-02:** solo borra lo que el ERP ya tiene (se le
     pregunta si hay valor, sin traerlo). Lo que el ERP no tiene se queda en
     la app, para no perderlo. La ubicación en el mapa, el contrato y el
     titular no tienen campo en el ERP y se quedan. Ver
     `22_BITACORA_ERPNEXT.md`, "Corrección · Bajas y datos sensibles".
   - Sin el ERP, la app los sigue guardando: así funciona para quien la usa
     sola.

**Permiso nuevo `sueldos.ver`, del tipo `solo_admin`:**
- el admin lo tiene siempre;
- a cualquier otro se le quita aunque se lo den por rol o por persona;
- la pantalla de Permisos lo muestra bloqueado.

**Se quitó:**
- la brecha salarial (ruta, pantalla y menú);
- el género, el salario y el carnet de la plantilla de vacaciones;
- la copia `datos_erp`;
- el legajo con archivos (tabla `documento_empleado`).

**Seguridad (lo que encontró la revisión):**
- **Agenda:** quien arma un evento ve que un invitado no está y las fechas.
  El tipo de permiso lo ven solo quien tiene `agenda.todos` o el jefe de su
  equipo. Además:
  - el aviso no mira más de 62 días;
  - los invitados tienen que ser de la empresa.
- **Permisos:**
  - aprobar o rechazar un permiso en el que uno no interviene responde "no
    encontrado", sin decir su estado;
  - crear uno exige que el empleado sea de la empresa;
  - las búsquedas de solapes y "mis permisos" filtran por empresa.
- **Ids de otra empresa:** área, sucursal, equipo, horario, patrón y
  empleado se revisan (`PrismaService.exigirDeLaEmpresa`). Aplica en:
  - empleados;
  - sucursales;
  - equipos;
  - tolerancias;
  - asignación de horarios.
- **Logs:** la ruta del calendario ICS se escribe como
  `/agenda/ics/[oculto]`.

**Verificado en 8083:**
- **Seguridad, sin integración: 63/63.** Antonio (trabajador), RRHH, el admin
  y el admin de una segunda empresa creada solo para la prueba (y borrada
  al terminar). Se probaron ficha, sueldo, documentos, kardex, vacaciones,
  permisos, marcas, reportes y agenda. Cada uno ve lo suyo. RRHH no ve
  sueldos ni aunque el admin se lo dé, y nada cruza entre empresas.
- **Seguridad, con la integración: 66/66.** Además: lo sensible no está en la
  app, Antonio ve su sueldo de su propia ficha del ERP (HR-EMP-00005) y la
  auditoría anota cuando el admin mira uno ajeno.
- **Pantallas: 24 comprobaciones.** La vista previa avisa 90 datos para
  borrar sin mostrar los valores, y "Aplicar" los borra de 45 fichas. Una
  falló por la prueba misma (buscaba un texto que también está en el aviso)
  y pasó al corregirla. Las pruebas
  revisaron "Mi perfil", y la ficha y el kardex vistos por RRHH y por el
  admin.
- **El ERP:** las escrituras pasaron por el proxy de pruebas y no hubo
  ninguna.

**Consecuencias.**
- **Sin el ERP, el sueldo lo cambia solo el admin.** RRHH ya no lo ve ni lo
  edita en la app.
- **Si el ERP no responde, no hay sueldo en pantalla** (dice que el ERP no
  respondió). El resto de la ficha sigue.
- **Lo visible a propósito:**
  - la agenda de un compañero de la misma área muestra sus permisos, como
    antes (ADR-025);
  - los cumpleaños, los nombres, los correos y las fotos son de toda la
    empresa;
  - `reportes.ver` de un jefe alcanza a toda la empresa.
- **Producción:** hay que correr "Aplicar" con la integración prendida una
  vez, para borrar lo que la app ya había copiado (docs/23).

## ADR-056 · ERPNext fase 4b: el saldo de vacaciones como cuenta corriente (2026-10-02)

**Contexto.**
- **Lo que pidió el usuario:** "Para el 4b acá calculamos y mandamos, pero
  ¿cómo funciona en el ERP? Sugiéreme lo mejor". Aceptó la propuesta: "Estoy
  de acuerdo, sigue así".
- **Cómo lleva el ERP las vacaciones (HRMS 16, revisado en `gemmatex-dev`):**
  - la asignación (Leave Allocation) da días a una persona para un período,
    y cada licencia la consume;
  - no permite dos asignaciones del mismo tipo que se pisen;
  - permite **un solo** ajuste (Leave Adjustment) por asignación, y un ajuste
    "Reduce" no puede pasar el saldo;
  - **permite cambiar los días de una asignación ya confirmada**, y lo deja
    en su historial;
  - las políticas de licencia (Leave Policy) calculan solas, pero no
    soportan la ley boliviana: 15, 20 o 30 días según antigüedad, gestiones
    por aniversario, medias jornadas.

**Decisión: la app calcula y el ERP refleja, como cuenta corriente.**
- **Una asignación de "Vacación" por persona del ERP,** desde su fecha de
  ingreso hasta 2099-12-31.
  - **Los días son lo ganado en las gestiones cerradas más los ajustes de
    RRHH** (saldo inicial, corrección, tomada antes del sistema,
    compensación).
  - **Las licencias de la fase 4a la consumen,** así el saldo del ERP es el de
    la app.
- **Se actualiza sola** cada 10 minutos, con la casilla "Mandar los saldos de
  vacaciones al ERP" prendida:
  - cuando cumple otro año o cambia un ajuste, se cambian los días de la
    misma asignación;
  - si cambia la fecha de ingreso, se anula y se crea otra;
  - si la persona deja de estar vinculada o no tiene nada, se anula.
- **Varias fichas de la misma persona:** lo ganado se cuenta una vez y los
  ajustes y lo tomado se suman.
- **No se manda, y queda "para revisar":**
  - una persona sin fecha de ingreso;
  - fichas con fechas de ingreso distintas;
  - los ajustes que restan más de lo ganado, porque el ERP no acepta una
    asignación negativa.
- **Si el ERP ya tiene una asignación de "Vacación" cargada a mano,** no se
  pisa: queda como error, y RRHH decide.
- **El ERP no calcula nada:** sin políticas de licencia, y el tipo
  "Vacación" sigue permitiendo saldo negativo, para no rechazar un adelanto
  que la app aprobó.
- **"Comparar saldos"** lee el saldo del ERP de cada persona
  (`get_leave_balance_on`, con todas las licencias del período) y lo pone al
  lado del de la app.
- **El detalle por gestión y cada ajuste con su motivo quedan en la app.**

**Implementación:**
- tabla `erp_vacacion` (migración `20261002120000_erp_vacacion`);
- dominio `erp-vacaciones.ts`, con 8 pruebas;
- `ErpVacacionesService`;
- rutas `GET /integraciones/erpnext/vacaciones`, `POST .../reintentar` y
  `GET .../comparar`;
- sección "6 · Saldos de vacaciones al ERP". Los envíos del contacto pasaron
  a la 7.

**Verificado en 8083 contra `gemmatex-dev` (17/17):**
- 15 asignaciones creadas, y las 15 con el mismo saldo en la app y en el ERP.
- Un ajuste de +2,5 días en la app cambió los días de la misma asignación
  (de 3 a 5,5) y el saldo siguió igual. Al borrarlo, volvió a 3. El ERP
  guarda las dos versiones en su historial.
- Las 25 "para revisar" son datos de prueba inventados (vacaciones tomadas
  antes del sistema de hasta 344 días). Producción no tiene ningún ajuste de
  vacaciones.

**Consecuencias.**
- **La fecha de ingreso manda en el saldo:** viene del ERP, y si cambia allá,
  cambian lo ganado y la asignación.
- **Una diferencia en "Comparar saldos"** suele ser una licencia que no llegó
  al ERP (sección 5) o días que el ERP cuenta distinto que la app (feriados,
  días libres).
- **Pagar vacaciones al retiro en el ERP** (Leave Encashment) usa este saldo.

## ADR-057 · ERPNext fase 6: el control de cada noche (2026-10-02)

**Contexto.**
- **Lo que pasó el 2026-10-01:** el servidor se reinició y la API quedó sin
  los datos del ERP desde las 17:16 hasta las 10:25 del día siguiente. Nadie
  se enteró hasta que el usuario vio que "no hace push de las asistencias".
- **Lo que ya había:** cada envío (marcas, días, permisos, saldos) sabe lo
  que **anotó** que mandó. No miraba lo que **hay de verdad** en el ERP: algo
  anulado o borrado allá no se notaba.
- **Lo que pidió el usuario:** "Sí, empieza con la fase 6 de control".

**Decisión: un control que mira el ERP y no corrige nada.**
- **Cuándo corre:** cada noche, desde las 3:00 (hora de la empresa), una vez
  por día y solo con la integración prendida. También con "Revisar ahora" en
  la sección 8 de Integraciones.
- **Qué mira del ERP:** solo lo que creó el usuario de integración (filtra
  por `owner`). Lo que carga RRHH allá no cuenta.
- **Qué compara:**

  | Área | Total | Día por día (14 días) | Además |
  |---|---|---|---|
  | Marcas | Employee Checkin del ERP contra las anotadas como mandadas | Marcas de fichas vinculadas contra registros del ERP | Pendientes, por sacar, con error, envío en pausa |
  | Días calculados | Attendance confirmadas del ERP (sin las de licencias) contra las mandadas | Días mandados contra asistencias del ERP | Días calculados que faltan mandar o actualizar |
  | Permisos | Leave Application confirmadas contra las mandadas | — | Pendientes, por anular, con error |
  | Saldos de vacaciones | "Comparar saldos" persona por persona | — | Para revisar, con error |
  | Contacto | — | — | Envíos con error o esperando |

- **Un área apagada** se muestra como "Apagado" y no se compara.
- **Dónde queda el resultado:** en el ajuste `integracion.erpnext.control`, y
  lo muestra la sección 8: estado por área, qué no coincide en palabras, y la
  tabla día por día.
- **Aviso:** si el control de la noche encuentra diferencias, deja un aviso
  "Control del ERP" en la campana de los admin, que lleva a Configuración →
  Integraciones (`?tab=integraciones`). "Revisar ahora" no avisa: el que lo
  aprieta ya lo está viendo.
- **No corrige:** decidir qué hacer (reintentar, reponer, revisar en el ERP)
  es de quien lo mira. Mandar de nuevo algo que alguien anuló a propósito en
  el ERP sería peor que avisar.

**Implementación:**
- `ErpControlService`, que revisa cada 30 minutos si ya corrió el de la
  noche;
- `ErpnextCliente.cuenta` (`frappe.client.get_count`);
- rutas `GET` y `POST /integraciones/erpnext/control`;
- sección "8 · Control" y la línea del último control en la conexión;
- la plantilla `erp_control` en la campana y en el Inicio;
- `?tab=` en Configuración.

**Verificado en 8083 contra `gemmatex-dev`:**
- **15/15:**
  - con todo igual, marcas (26 062), días (9427) y permisos (22) coinciden,
    en total y día por día;
  - al anular a propósito una asistencia en el ERP, el control dice "Falta 1
    día en el ERP" y marca el 22/09 (app 44, ERP 43);
  - cuando la app la vuelve a mandar, vuelve a coincidir;
  - la pantalla y "Revisar ahora" funcionan.
- **El control de la noche** corrió solo al arrancar la API (después de las
  3, sin control nocturno de ese día) y dejó el aviso a los 2 admin.

**Consecuencias.**
- **Un corte como el del 2026-10-01 se nota al día siguiente,** por la
  mañana, en vez de cuando alguien lo busca.
- **Los saldos "para revisar" cuentan como diferencia:** mientras haya, el
  control avisa. Es a propósito: son personas cuyo saldo no está en el ERP.

## ADR-058 · Fase 7a: el finiquito estimado, base del tope de adelantos (2026-10-02)

**Contexto.**
- **Lo que pidió el usuario:** adelantos de sueldo y préstamos, que aprueba
  RRHH, paga Finanzas y quedan registrados, con un tope de "3 sueldos…
  veamos el finiquito y los descuentos con la realidad boliviana… para que la
  empresa no pueda perder". Después: "Sí, escríbelo en el plan y empieza con
  el finiquito".
- **El riesgo:** si alguien debe más de lo que la empresa le pagaría al irse,
  la diferencia se pierde. El plan completo está en
  `19_INTEGRACION_ERPNEXT.md`, fase 7.

**Decisión: la deuda nunca pasa del finiquito.**
- **Puede pedir** = el menor entre 3 sueldos y el finiquito estimado, menos
  lo que ya debe. Hasta que existan los adelantos, la deuda es 0.
- **El finiquito estimado** es lo que la empresa le pagaría si renuncia hoy,
  que es el peor caso: el desahucio (3 sueldos) solo va en un despido y no
  entra.

  | Concepto | Cálculo |
  |---|---|
  | Indemnización | Un sueldo por año; meses en doceavos y días en 360 avos. Desde los 90 días de trabajo |
  | Aguinaldo proporcional | Sueldo × meses del año ÷ 12, si trabajó más de 3 meses en el año |
  | Vacaciones | (saldo + duodécimas de la gestión en curso) × sueldo ÷ 30, con el cálculo de vacaciones de la app (ADR-022). Si tomó de más, resta |
  | Sueldo del mes | Días trabajados del mes × sueldo ÷ 30, menos los aportes del trabajador |

- **El sueldo:**
  - con la persona emparejada y la integración prendida, es el total ganado
    (básico + bono de antigüedad), leído del ERP al momento y sin guardarlo
    (ADR-055);
  - los aportes salen de los descuentos del trabajador en el ERP;
  - sin integración, es el salario de la ficha, con 12,71 % de aportes (AFP y
    solidario de `APORTES_ERP`);
  - mientras el ERP no tenga planilla, es el sueldo actual, no el promedio de
    los últimos 3 meses.
- **Quién lo ve:**
  - el admin (`sueldos.ver`), en el kardex de cualquiera. Queda en la
    auditoría (`finiquito.ver`) y en el historial del kardex;
  - cada persona el suyo en Mi perfil, **solo si el admin prende la casilla**
    "Que cada persona vea el suyo". Viene apagada hasta que contabilidad
    valide el cálculo (ajuste `finiquito`, auditado como
    `finiquito.configurar`);
  - RRHH no lo ve (403). Con los adelantos va a ver solo "dentro del límite"
    o "pasa el límite".
- **Es un estimado, no un documento oficial,** y la pantalla lo dice. El
  finiquito de verdad lo calcula contabilidad.

**Implementación:**
- dominio: `finiquitoEstimado` y `REGLAS_FINIQUITO`
  (`libs/domain/src/finiquito`), con 10 pruebas;
- API: `FiniquitoService` y las rutas `GET /mi-ficha/finiquito`,
  `GET /empleados/:id/finiquito` y `GET`/`PUT /config/finiquito`;
- pantalla: `app-finiquito`, en el kardex (con la casilla) y en Mi perfil.

**Verificado en 8083:**
- **19/19 de permisos y pantallas:** el admin lo ve; una persona ve el suyo
  solo con la casilla prendida; RRHH recibe 403; la auditoría anota
  `finiquito.ver`.
- **Los montos, a mano,** con una ficha sin emparejar (sueldo 4550, ingreso
  28/03/2022, al 02/10/2026):
  - indemnización 20 525,56 (4 años, 6 meses y 4 días);
  - aguinaldo 3425,14 (9,03 meses);
  - vacaciones 10 616,67 (60 días pendientes y 10 en curso);
  - sueldo del mes 264,78 (2 días, menos 12,71 %);
  - total 34 832,15, tope 13 650 (3 sueldos).

**Consecuencias.**
- **Contabilidad tiene que validar el cálculo antes de prender la casilla**
  y antes de los adelantos. Lo que tiene que confirmar está en el doc 19.
- **Las reglas son parámetros** (`REGLAS_FINIQUITO`): 90 días, 3 meses, 3
  sueldos y mes de 30 días. Si contabilidad cambia alguna, se cambia ahí.
- **Las vacaciones dependen de la escala de la app:** la gestión que cierra a
  los 5 años da 20 días. Si contabilidad dice que son 15 hasta "5 años y un
  día", cambia la escala, no el finiquito.

## ADR-059 · Fase 7b: adelantos de sueldo, con el tope del finiquito (2026-10-03)

**Contexto.**
- **El plan:** fase 7 del doc 19. El tope de deuda ya existe (ADR-058).
- **Lo que decidió el usuario:**
  - "que solo sea visto entre el RRHH y Admins, pero aprobado por RRHH";
  - el sueldo de los "3 sueldos" es el **promedio de las últimas 3
    boletas**;
  - **recién a los 90 días** de trabajo se puede pedir (el mismo plazo de
    la indemnización).
- **Lo que hay en el ERP (revisado el 2026-10-03, también en producción, solo
  lectura):**
  - **sin historial de sueldos:** 0 boletas (Salary Slip), 0 planillas y 0
    estructuras salariales. Solo está el sueldo actual de cada persona;
  - el "Adelanto de empleado" (Employee Advance) necesita el rol "Expense
    Approver" en el usuario de integración;
  - **la cuenta:** el ERP exige una cuenta de tipo "por cobrar". "1010211002
    - ANTICIPO DE SUELDOS Y SALARIOS" no tiene tipo, y "1610 - Avances de
    Empleado" es "por pagar". Si no se le da una, el ERP usa la de la
    compañía al confirmar.

**Decisión: se pide en la app, lo aprueba RRHH y lo paga Finanzas en el ERP.**
- **Quién hace qué** (permisos del catálogo, ADR-029):

  | Permiso | De fábrica | Qué deja |
  |---|---|---|
  | `adelantos.pedir` | Todos (desde el 2026-10-05) | Pedir un adelanto. El admin lo puede apagar en Configuración → Permisos, por rol o por persona |
  | `adelantos.ver` | RRHH y admin | Ver las solicitudes de todos, lo que debe cada uno y si entra en el tope |
  | `adelantos.aprobar` | Solo RRHH | Aprobar o rechazar. El admin mira, pero no aprueba |

  Un jefe no ve los adelantos de su gente. Nadie aprueba el suyo propio.
- **El tope** (dominio, `limiteAdelanto`):
  - **puede pedir** = el tope del finiquito − lo que debe − lo pedido sin
    aprobar;
  - lo pedido sin aprobar cuenta: dos pedidos a la vez no pasan el tope
    entre los dos (además, cada pedido y cada aprobación se hacen con un
    candado por persona en la base);
  - **antes de los 90 días, sin fecha de ingreso o sin sueldo, no puede.**
- **El sueldo de base** (también para el finiquito): el promedio del total
  ganado de las 3 últimas boletas del ERP; con menos de 3, el sueldo actual.
  Hoy es siempre el actual, porque el ERP no tiene boletas.
- **Qué ve cada uno:**
  - **la persona:** cuánto puede pedir, lo que debe, lo que tiene pedido y
    sus adelantos;
  - **RRHH:** cada pedido con "Dentro del límite" o "Pasa el límite" y lo que
    debe la persona, sin el tope ni el sueldo. "Pasa el límite" no se puede
    aprobar;
  - **el admin** (`sueldos.ver`): además, el tope y lo que puede pedir.
- **El camino de un adelanto:**
  - pedido → aprobado (o rechazado, o cancelado por quien lo pidió) →
    pagado → descontado;
  - **con el ERP** (sección 9 de Integraciones prendida y la persona
    emparejada): al aprobarlo va por la cola (`erp_envio`, tipo `adelanto`)
    y se crea confirmado como Employee Advance, marcado "descontar del
    sueldo". Finanzas lo paga desde el ERP. La app lee su estado: pagado,
    descontado (devuelto) o anulado. Lo que dice el ERP no se marca a mano;
  - **sin el ERP:** RRHH marca "pagado" y "descontado" en la app.
- **La cuenta contable no se elige en la app:** es la que contabilidad pone
  en la compañía del ERP, porque es una decisión de contabilidad.
- **Avisos:** a quienes aprueban, cuando llega un pedido; a la persona, cuando
  se aprueba o se rechaza.
- **Se guarda en la app** (tabla `adelanto`): el monto, el motivo y el
  estado. El pedido nace en la app, y sin eso no hay tope. El sueldo sigue sin
  guardarse (ADR-055). La auditoría queda en `entidad = 'adelanto'`, fuera
  del historial del kardex: el kardex lo puede ver alguien que no es RRHH.

**Implementación:**
- **dominio:** `adelantos.ts` (`sueldoBase`, `deudaAdelantos`,
  `limiteAdelanto`, `dentroDelLimite`), 10 pruebas;
- **base:** tabla `adelanto` y enum `EstadoAdelanto` (migración
  `20261003120000_adelanto`);
- **API:**
  - `AdelantosService` y las rutas `GET /adelantos/mio`, `POST /adelantos`,
    `GET /adelantos`, `POST /adelantos/:id/cancelar`, `.../aprobar`,
    `.../rechazar` y `.../marcar`;
  - `ErpAdelantosService` (crear en el ERP y leer el estado);
  - la cola y el control de la noche separan el contacto de los adelantos;
  - `ErpnextCliente.boletasDe`;
  - un 403 del ERP ahora dice qué permiso falta, en vez de "rechazó la clave";
- **pantalla:**
  - "Adelantos" en Mi espacio, con el ícono de billetera;
  - la sección "9 · Adelantos al ERP";
  - los avisos en la campana y en el Inicio.

**Verificado en 8083 (62/62):**
- de fábrica nadie pide, y RRHH y el admin ven las solicitudes;
- con el permiso, Luis puede pedir hasta 13 650 (3 × 4550). Lo pedido cuenta,
  y uno de 9000 ya no entra;
- RRHH ve "Dentro del límite" sin el tope; el admin ve el tope, pero no
  aprueba;
- aprobar, rechazar (con motivo) y cancelar funcionan, con los avisos y la
  auditoría;
- al bajarle el sueldo, RRHH ve "Pasa el límite" y no lo puede aprobar;
- sin ERP, se marca pagado y descontado, y vuelve a poder pedir;
- con menos de 90 días no puede ("desde el 02/12/2026");
- **en la cola, sin el rol:** el ERP respondió "Permiso insuficiente para
  Employee Advance", no se creó nada, y RRHH y la sección 9 lo muestran;
- **también pasan** las pruebas del finiquito (19/19) y de seguridad
  (63/63).

**Consecuencias.**
- **Para usarlo en producción falta:**
  - contabilidad: validar el finiquito y elegir la cuenta de anticipos de la
    compañía (de tipo "por cobrar");
  - el rol "Expense Approver" en el usuario de integración.
- **Cambio del 2026-10-05:** el usuario pidió "todos deberían poder pedir
  adelantos". Ahora `adelantos.pedir` viene de fábrica para todos los roles,
  y se puede apagar por rol o por persona. Después de desplegar, todos ven
  "Adelantos" en el menú.
- **El descuento en la boleta** espera a la planilla del ERP: el adelanto ya
  va marcado "descontar del sueldo", pero hasta que exista la planilla,
  Finanzas registra la devolución a mano en el ERP.

**Verificado con el ERP (2026-10-05, `adelanto-erp.js`, 18/18).** Contra
`gemmatex-dev`, ya con el rol "Expense Approver", se hizo el camino completo:
pedir, aprobar, el adelanto en el ERP (sin asiento), el pago (debe anticipo,
haber banco) y la devolución en dos partes (debe caja, haber anticipo). La
app pasó de "pagado" a "descontado", y el control de la noche coincide.
Falta probar el descuento por planilla, que necesita la planilla del ERP.
- **El préstamo** (cuotas mensuales) sigue en el plan.

## ADR-060 · Vacaciones como el kardex de RRHH: gestión por gestión, documento y colectivas (2026-10-05)

**Contexto.**
- **Lo que mostró el usuario:** el "Kardex histórico individual de
  vacaciones" que RRHH arma en papel:
  - un resumen por gestión: período, antigüedad, días generados, saldo
    anterior, total disponible y días gozados;
  - el detalle de cada vacación: gestión, inicio, finalización,
    reincorporación, días hábiles y documento de autorización (formulario,
    comunicado de vacaciones colectivas o crónica laboral);
  - el saldo pendiente, con las duodécimas de la gestión en curso, que el
    colaborador firma.
- **Lo que pidió:** "detalles de gestión a gestión", que el registro de los
  días tomados es importante, y el diseño de Permisos.
- **La gestión:** si entró el 03/03/2025, la gestión va del 03/03/2025 al
  02/03/2026. El cálculo ya era así, pero la pantalla mostraba solo "mar
  2025 → mar 2026".
- **Sus decisiones:**
  - una vacación pasada con fechas se registra como permiso aprobado;
  - el saldo en grande es con duodécimas, como el papel;
  - los días que gana al cumplir un año los usa en la gestión siguiente, y
    los pide por partes;
  - suman las vacaciones colectivas (también por sucursal) y el kardex para
    firmar.

**Decisión.**
- **El kardex gestión por gestión** (`libroVacaciones`, en el dominio):
  - cada fila es un año de trabajo, de la fecha de ingreso al día anterior
    al aniversario;
  - arranca con el saldo que trae, resta lo gozado en ese año (cada vacación
    por la fecha en que empieza; lo registrado sin fecha, en la gestión que
    elige RRHH) y suma los días que gana al cumplirlo;
  - en la fila de la gestión en curso, lo generado son las duodécimas al día
    de hoy.
- **Las duodécimas cuentan meses y días:** días de la escala / 12 × (meses +
  días / 30). Del 01/03 al 28/09 son 6 meses y 27 días: 8,63, como el papel.
  Antes se contaban solo meses completos (7,5). El finiquito estimado usa el
  mismo número.
- **El saldo en grande es el saldo con duodécimas** (`saldoConDuodecimas`;
  desde ADR-106 el número principal es el saldo sin duodécimas).
  Al lado va "puede pedir ya": el de las gestiones cumplidas, el que miran
  las reglas de la solicitud. Así se muestra en Vacaciones, Permisos, el
  Inicio y el kardex del trabajador.
- **Registrar con fechas = permiso aprobado:**
  - RRHH usa la Nueva solicitud para otra persona ("Registrar vacación"), con
    el documento de autorización (formulario, crónica laboral u otro) y su
    número o fecha;
  - cuenta los días hábiles como cualquier permiso, esos días dejan de salir
    como falta y, con el ERP, van como licencia;
  - el saldo no lo frena: es un hecho. Lo que diría la previa queda como
    aviso.
- **Registrar sin fechas:** los ajustes de siempre (crónica laboral, saldo
  inicial, correcciones, pagados al retiro), ahora con documento.
- **La reincorporación** se calcula: el primer día que la persona debía
  trabajar después de la vacación, con su horario y sin feriados. Con medio
  día, vuelve el mismo día.
- **Vacaciones colectivas:**
  - un comunicado de la empresa para toda la gente o algunas sucursales;
  - primero se mira quién entra: queda fuera quien ya tiene un permiso esos
    días, quien entró después o quien no trabaja esos días;
  - crea un permiso de vacación aprobado por persona, con los días hábiles
    de su horario;
  - no cuenta como período del trabajador para el fraccionamiento (lo decide
    la empresa);
  - anularla anula esos permisos y les devuelve los días.
- **El kardex para firmar:** una hoja como la de RRHH con los datos del
  colaborador, el resumen, el detalle, la regularización del saldo y las
  firmas.
- **Permisos cuenta las vacaciones en días hábiles:** en la lista y en el
  detalle, una vacación del 8 al 13 de agosto dice "5 días hábiles", no "6
  días". Los demás permisos siguen en días corridos.
- **El diseño de Permisos v2** para todo Vacaciones, a todo el ancho.

**Implementación:**
- **dominio:** `libro.ts` (`libroVacaciones`), `duodecimas`, `ultimoDia` y
  `saldoConDuodecimas`; las colectivas no cuentan períodos;
- **base** (migración `20261005120000_vacaciones_kardex`):
  - `permiso.documento`, `documento_detalle` y `colectiva_id`;
  - `vacacion_ajuste.documento`;
  - la tabla `vacacion_colectiva`;
- **API:**
  - el detalle de vacaciones trae `libro`, y cada vacación su gestión,
    reincorporación y documento;
  - `ReportesService.reincorporacionLote`;
  - rutas `GET /vacaciones/colectivas`, `POST .../previa`, `POST` y
    `POST .../:id/anular`;
  - la alta directa de permisos acepta `documento` y `documentoDetalle`;
  - las listas y el detalle de permisos traen `diasHabiles` para las
    vacaciones;
- **pantallas:**
  - Vacaciones (tablero y "mis vacaciones");
  - el detalle de la persona;
  - `/permisos/vacaciones/colectivas`;
  - `/permisos/vacaciones/:id/kardex`;
  - "Registrar vacación" en la Nueva solicitud.

**Verificado en 8083 (`vac-kardex.js`, 38/38).** Se cargó el caso del papel
en Luis Mamani, que entró el 01/03/2023 como la persona del papel:
- las 4 gestiones con sus fechas exactas;
- 11 días "según crónica laboral" en la gestión 2;
- las vacaciones con fechas y formulario;
- tres colectivas de CEIBO;
- la reincorporación y el documento de cada una;
- quién lo ve;
- anular una colectiva;
- las pantallas.

También pasan las pruebas de seguridad (63/63), adelantos (62/62) y
finiquito (19/19).

**Diferencias con el papel, por contar con el calendario:**
- del 31/12 al 03/01, con el 1 de enero feriado, son 3 días hábiles; el
  papel dice 2;
- del lunes 06/07 al viernes 10/07 son 5; el papel dice 4.

El papel cuadra en su total (45 + 8,63 − 35 = 18,63), pero con los días
contados por el calendario el saldo es otro. RRHH tiene que revisar esas
filas antes de cargarlas.

**Agregado el mismo día (a pedido del usuario):**
- **Los días de una colectiva se eligen con dos toques** en el calendario,
  como en la Nueva solicitud, con los fines de semana y los feriados en gris.
- **Todo lo de vacaciones llega al ERP** (verificado contra `gemmatex-dev`,
  `erp-vacaciones.js`, 22/22):
  - lo registrado por RRHH y las colectivas van como licencia de "Vacación".
    El ERP cuenta los mismos días hábiles que la app;
  - la descripción de la licencia dice el documento ("Formulario de
    solicitud de vacaciones: …" o "Comunicado de vacaciones colectivas: …").
    No entra en la huella: las licencias que ya están no se anulan ni se
    vuelven a mandar, tampoco en producción;
  - lo registrado sin fecha entra en la asignación (fase 4b): 45 ganados − 11
    = 34;
  - el saldo del ERP es el "puede pedir ya" de la app (las duodécimas no van
    al ERP);
  - anular una colectiva anula sus licencias en el ERP.

**Consecuencias.**
- **Lo que RRHH carga a mano pasa a ser un permiso,** con su documento, y se
  ve igual que lo pedido en la app.
- **Una colectiva con el ERP prendido** manda una licencia por persona.
- **El saldo en grande cambió de significado:** antes eran solo las
  gestiones cumplidas, ahora suma las duodécimas. Lo que se puede pedir sigue
  siendo lo cumplido, y lo dice al lado.

## ADR-061 · Descuentos del mes: el artículo 45 a la planilla del ERP (2026-10-05)

**Contexto.**
- **Lo que pidió el usuario:** "Probemos con descuentos con el mes de
  octubre. Cómo lo manda a la planilla o descuentos del ERP y de la app".
- **La regla es el reglamento interno, artículo 45** (doc 19, fase 5). Lo
  que faltaba confirmar quedó así:
  - el regreso tarde del almuerzo no cuenta: "No, solo la entrada";
  - llegar más de 30 minutos tarde es medio día de inasistencia, y esos
    minutos no suman además como atraso;
  - un permiso aprobado lo justifica;
  - un día de haber es el sueldo ÷ 30.
- **El ERP ya tiene planilla.** El 2026-10-05 se instaló en `gemmatex-dev`
  la app `gemmatex_inventory`, que trae la "Planilla del mes" boliviana
  (estructura "Planilla Bolivia - GXD"). Cómo trabaja:
  - el haber básico sale de la ficha y paga sobre un mes de 30 días;
  - RRHH llena los días pagados en el borrador;
  - suma a la boleta los Salarios Adicionales del período ("bonos,
    adelantos, descuentos que manda asistencia", dice su código);
  - confirma boleta por boleta, sin Entrada de Nómina.

**Decisión.**
- **Las sanciones las calcula el dominio** (`sancionesDelMes`) con el motor
  de asistencia:
  - los minutos de la primera entrada después de los 5 de tolerancia se
    acumulan en el mes y van por la escala (31 a 45: medio día; 46 a 60: 1;
    61 a 90: 2; 91 a 120: 3; 121 o más: 4);
  - más de 30 minutos tarde es medio día de inasistencia (1 día de sanción);
  - no venir es un día (2), que ya incluye el día no trabajado;
  - días sin marca de entrada pero con otras marcas van "para revisar" (puede
    ser un olvido);
  - no cuentan los descansos, los feriados, los días con permiso aprobado ni
    los días antes de la fecha de ingreso;
  - quien no tiene ninguna marca en el mes no se sanciona solo (puede ser
    alguien que no marca).
- **La pantalla Descuentos del mes** (RRHH, permiso `descuentos.gestionar`):
  - el mes que pasó, o el mes en curso hasta ayer;
  - por persona: atrasos, inasistencias, días de sanción, adelantos por
    descontar y lo que ya está en el ERP, con el detalle día por día;
  - RRHH ajusta los días con un motivo, por ejemplo una ausencia en el puesto
    o una justificación;
  - los montos los ve solo el admin, porque salen del sueldo;
  - los días sin goce del mes se muestran aparte, con "en la planilla van N
    días pagados".
- **Mandar a la planilla del ERP:** un Salario Adicional (Additional Salary)
  confirmado por persona y concepto, con fecha del último día del mes:
  - "Descuento por atrasos" y "Descuento por inasistencias", días × sueldo ÷
    30. El sueldo se lee del ERP al mandar (básico más bono de la ficha) y no
    se guarda;
  - "Adelanto de sueldo" por cada adelanto pagado sin descontar, ligado a su
    Employee Advance;
  - lo ya mandado igual no se repite;
  - si cambiaron los días, se anula y se manda de nuevo. Si el ERP no deja
    anular, el anterior sigue valiendo y queda "no se pudo cambiar".
- **El orden con la Planilla del mes:**
  1. RRHH arma los borradores en el ERP; eso da la asignación salarial;
  2. la app manda los descuentos;
  3. RRHH confirma. Al confirmar, cada boleta se recalcula y suma lo
     mandado.

  El ERP no acepta un Salario Adicional de quien no tiene asignación, y la
  app lo dice así: "arma primero los borradores de la Planilla del mes". A
  una boleta ya confirmada la app no le suma ni le quita nada, y lo avisa.
- **El adelanto queda "Descontado"** en la app cuando su Salario Adicional
  está en una boleta confirmada. Sin Entrada de Nómina, el ERP lo sigue
  mostrando "Paid".
- **Los permisos sin goce no van como descuento:** el ERP los tiene como
  licencia (ADR-051), pero la Planilla del mes paga 30 días igual. RRHH
  resta los días sin goce de los días pagados; la app se los muestra.

**Implementación:**
- **dominio:** `planilla/sanciones.ts` (`sancionesDelMes`,
  `sancionPorAtrasos`, `montoPorDias`, `ESCALA_ATRASOS`);
- **base** (migración `20261005200000_descuento_mes`): la tabla
  `descuento_mes`, una fila por persona, mes y concepto, con el ajuste, lo
  mandado y el documento del ERP;
- **API:**
  - `PlanillaModule`;
  - `GET /descuentos/:mes`, `PUT /descuentos/:mes/:empleadoId` (ajuste, de
    a medio día) y `POST /descuentos/:mes/mandar`;
  - `ErpnextCliente.boletasDelMes` y `adicionalesEnBoleta`;
  - `ErpAdelantosService.refrescar` cuenta lo descontado en boletas;
- **pantalla:** `/descuentos`, en el menú de RRHH.

**Verificado en 8083 contra `gemmatex-dev` (`descuentos-octubre.js`,
43/43).** Octubre, con marcas de prueba del 1 al 3:
- Jose Luis: 42 minutos (el almuerzo no cuenta) → medio día;
- Jhammil: no vino (2) y llegó 40 minutos tarde (1) → 3 días, más un
  adelanto de Bs 800 pagado en el ERP;
- Luis Mamani: 50 minutos tarde → 1 día, más un día sin goce;
- Antonio: puntual, con 1 día que ajustó RRHH.

Los 5 Salarios Adicionales entraron en las boletas de la Planilla del mes
con los montos exactos, y las boletas cuadraron con las reglas de la
planilla. También pasan `descuentos-ui.js`, adelantos (58/58), seguridad
(63/63) y el dominio (172).

**Consecuencias y pendientes.**
- **Corregir después de mandar necesita permiso en el ERP.** En HRMS, de
  fábrica, solo System Manager puede anular un Salario Adicional. Hay que
  darle "Cancelar" a HR Manager en "Salario Adicional" (administrador de
  permisos de rol). Sin eso, la app avisa y deja el anterior.
- **La base del día:** la app usa el básico más el bono de la ficha
  (`custom_gx_seniority_bonus`). La Planilla del mes calcula su propio bono
  de antigüedad: Jose Luis, 10.000 en la ficha y 11.089 de total ganado.
  Medio día sale 166,67 con lo primero y 184,82 con lo segundo. RRHH y
  contabilidad tienen que decir cuál vale.
- **Los días sin goce los resta RRHH a mano** en la Planilla del mes. Para
  que sea solo, la planilla del ERP tendría que leer las licencias sin goce.
- **Sin Entrada de Nómina no hay asiento:** el anticipo sigue abierto en la
  cuenta de avances hasta que contabilidad registre la planilla.

**Agregado el 2026-10-06 (ADR-061): un día sin marcas de nadie no es
falta.**
- **Lo que pasó:** probando septiembre en 8083, cuyos datos se cortan a
  mediados de mes, la app tomó los días siguientes como "no vino" de todos.
  Jhammil quedó con Bs 2.166,67 de inasistencias, y Jose Luis con 8.333,33.
  En producción pasaría lo mismo si un equipo se cae o deja de sincronizar.
- **Ahora:** si nadie de la sucursal marcó un día laborable, ese día va
  "para revisar" y no se sanciona solo (tipo `sin_datos`). RRHH lo carga
  con un ajuste si de verdad faltaron.
- **El costo:** en una sucursal de una o dos personas, una falta de todos
  el mismo día también queda para revisar.

## ADR-062 · Préstamos: un adelanto en cuotas mensuales (2026-10-06)

**Contexto.**
- **El plan de la fase 7** (doc 19): el préstamo sigue el camino del
  adelanto, con un plan de cuotas, y se descuenta una cuota fija por mes.
  El ERP 16 no trae préstamos (la app "Lending" no está instalada).
- **El plan decía** armar cada préstamo como un Salario Adicional
  recurrente, con desde y hasta.
- **Lo que mostró la prueba de octubre** (ADR-061):
  - el usuario de integración no puede anular un Salario Adicional;
  - la Planilla del mes suma lo que hay en el mes, y bloquea lo que llega
    con la boleta ya confirmada.

  Un recurrente que hay que cortar (si paga antes, se va o se corrige la
  cuota) habría quedado descontando solo, sin forma de pararlo desde la
  app.

**Decisión.**
- **Un préstamo es un adelanto con cuotas** (`adelanto.cuotas`, de 1 a 12;
  1 es un adelanto):
  - el mismo pedido, el mismo tope (el préstamo cuenta entero desde que se
    pide), la misma aprobación de RRHH;
  - en el ERP, el mismo Employee Advance, que paga Finanzas. Su descripción
    dice el plan.
- **Cada mes, Descuentos del mes manda la cuota que toca** como Salario
  Adicional "Cuota de préstamo", ligado al Employee Advance:
  - cuotas iguales al centavo, y la última lleva el redondeo
    (`planDeCuotas`, `cuotaDelMes`);
  - la cuota sale de lo mandado en los meses anteriores. Si devolvió por su
    cuenta, se descuenta solo lo que falta;
  - empieza en la planilla del mes en que se paga. Un mes anterior al pago
    no lo muestra;
  - nada queda programado en el ERP para meses que todavía no llegaron.
- **Queda "Descontado"** cuando las cuotas en boletas confirmadas suman todo
  (como el adelanto en ADR-061).
- **Permiso aparte,** `prestamos.pedir` ("Pedir préstamos en cuotas"), de
  fábrica para todos, como el de adelantos. Con solo uno de los dos, la
  pantalla ofrece solo eso.
- **La pantalla** se llama "Adelantos y préstamos". Al pedir se elige "Cómo
  se descuenta" y se ve la cuota. Las listas dicen "en 6 cuotas de Bs 500".

**Implementación:**
- **dominio:** `planDeCuotas`, `cuotaDelMes` y `REGLAS_ADELANTO.cuotasMaximas`
  (12);
- **base:** migración `20261006120000_adelanto_cuotas`;
- **API:** `POST /adelantos` acepta `cuotas`; `/adelantos/mio` dice
  `cuotasMaximas` y `soloPrestamos`. Descuentos del mes trae, por cada
  adelanto, `cuotas` y `numero`, y manda "Cuota de préstamo";
- **pantallas:** Adelantos y Descuentos ("Préstamo, cuota 2 de 6").

**Verificado en 8083 contra `gemmatex-dev` (`prestamos-erp.js`, 29/29).**
- Jhammil pide Bs 1.000 en 2 cuotas desde la pantalla. RRHH lo aprueba y
  Finanzas lo paga en el ERP.
- La cuota 1 entra en la boleta de septiembre y la 2 en la de octubre, con
  la Planilla del mes. Después de la primera dice "Descontado Bs 500 de
  1000"; después de la segunda, "Descontado".
- Para tener dos meses cerrados, el pago se anotó en la app como del 20/09.
- También pasan adelantos (61/61), seguridad (63/63), la pantalla de
  descuentos (7/7) y el dominio (177). Octubre (`descuentos-octubre.js`) da
  42/43; la que falta es una fecha fija de la prueba, ya corregida.
- **Las pruebas de planilla no corren si alguien está usando la Planilla
  del mes del ERP.** Una corrida confirmó el borrador de octubre que otra
  persona había armado para Jose Luis. Se dejó como estaba (doc 22, fase 7c).

**Pendiente.**
- **Contabilidad tiene que decir cuánto se puede descontar por mes** según
  la ley. Hoy la app limita el total (el tope), no la cuota.
- **En el ERP, el concepto "Cuota de préstamo"** con la cuenta de anticipos
  (doc 23, fase 7c).

## ADR-063 · Solicitudes: un lugar para permisos, vacaciones, anticipos y préstamos (2026-10-06)

**Contexto.**
- **Lo que pidió el usuario:** "QUiero poner todo en un lugar. Me refiero a
  solicitudes. Y ahi poder solicitar ANTICIPO, PRESTAMO, PERMISOS,
  VACACIONES", cambiando la regla:
  - los permisos se piden para que RR.HH. los evalúe y corrija si son con
    goce o no, licencia médica y demás;
  - no hay "a cuenta de vacación" al pedir: lo decide RR.HH. ("de primera es
    de permiso");
  - las vacaciones se planifican con 2 o 3 días de anticipación, para que el
    jefe lo prevea, y los días dentro de ese plazo quedan bloqueados. Se
    pueden pedir de a poco;
  - se queda la estética y el seguimiento de Permisos; las solicitudes nuevas
    usan lo mismo que vacaciones y permisos.
- **Sus decisiones (todas las recomendadas):**
  - 3 días hábiles de anticipación;
  - RR.HH. califica al aprobar;
  - una pista sin efecto (salud, trámite, familiar, personal);
  - una sola lista para el seguimiento.

**Decisión.**
- **Tipo nuevo "permiso" (sin calificar),** con `pista` y `tipo_pedido`:
  - la persona solo pide "permiso" o "vacacion" (la API rechaza los demás);
  - el jefe aprueba o rechaza sin calificar;
  - RR.HH. no puede dar la aprobación final sin elegir con goce, sin goce,
    licencia médica, a cuenta de vacación u otro. "A cuenta" revisa el saldo;
  - corregir a un tipo que descuenta también revisa el saldo;
  - RR.HH. que registra por otra persona pone el tipo final, nunca "permiso";
  - al ERP solo va lo aprobado, que ya está calificado (y por las dudas, un
    "permiso" no viaja).
- **Vacaciones con anticipación** (`diasAnticipacion`, 3 de fábrica, en
  Reglas):
  - lo más pronto es el día hábil número 3 después de hoy, con el horario de
    la persona (`ReportesService.diaHabilNumero`);
  - la previa bloquea antes de ese día y `GET /vacaciones/anticipacion` le
    dice al calendario cuál es. Los días anteriores van tachados y no se
    pueden tocar;
  - RR.HH. que registra queda libre.
- **Lo pedido sin aprobar cuenta en el saldo** de la previa (`enTramite`).
  Antes, dos pedidos a la vez podían pasarlo.
- **Nueva solicitud con "¿Qué necesitas?":** Permiso, Vacaciones, Anticipo y
  Préstamo, en un desplegable con su ícono y qué implica cada uno, como el de
  "Tipo de permiso" de antes (a pedido del usuario).
  - Anticipo y préstamo piden monto y cuotas con el diseño `pn-*`, y muestran
    el tope y la cuota.
  - Para otra persona no hay anticipo ni préstamo.
- **Seguimiento en una sola lista:**
  - **Mis solicitudes** junta permisos y anticipos o préstamos, con el mismo
    diseño y su camino (Pedido → RR.HH. → Pago → Descuento);
  - **Por aprobar** suma los anticipos y préstamos para quien los aprueba
    (RR.HH.). El jefe nunca los ve;
  - el **Historial** suma "Anticipos y préstamos" para RR.HH. y el admin;
  - cada anticipo o préstamo tiene su detalle (`/permisos/adelantos/:id`,
    `GET /adelantos/:id`), con el diseño `pd-*`.
- **Menú:** una sola entrada, "Solicitudes". La página "Adelantos" se quitó,
  y su dirección lleva a Solicitudes. Los avisos de anticipos abren su
  detalle.

**Implementación:**
- **dominio:** `previaSolicitud` con `enTramite` y `primerDia`;
- **base:** migración `20261006180000_permiso_sin_calificar`;
- **API:**
  - `PermisosService.calificar`;
  - `POST /permisos/:id/aprobar` con `calificacion`;
  - `GET /vacaciones/anticipacion`;
  - `AdelantosService.detalle`;
- **web:** `permiso-nuevo`, `calificacion.ts` (el selector del diálogo de
  aprobar), `adelanto-vista.ts`, `adelanto-detalle` y la lista de
  `permisos`.

**Verificado en 8083:**
- `solicitudes-f1.js` 31/31 (reglas, anticipación, calificación desde la
  pantalla);
- `solicitudes-f3.js` 21/21 (préstamo desde la pantalla, lista, el jefe no lo
  ve, RR.HH. lo aprueba, detalle, historial, menú);
- también `adelantos-7b.js` (61/61, ya en las pantallas nuevas),
  `vac-kardex.js` (41/41), `descuentos-ui.js` (7/7) y el dominio (179).

**Consecuencias.**
- **Para la gente:** ya no elige "con goce" ni "a cuenta de vacación". Las
  vacaciones de mañana ya no se pueden pedir desde la app: se piden a
  RR.HH., que las puede registrar.
- **Para RR.HH.:** califica cada permiso al aprobarlo, y ve en el mismo lugar
  los anticipos y préstamos por aprobar.
- **Las solicitudes viejas** conservan su tipo, y las pendientes se aprueban
  como antes.

## ADR-064 · Estado de cuenta y avisos de cobro de anticipos y préstamos (2026-10-07)

**Contexto.**
- **Lo que preguntó el usuario:** "Tenemos ese control de los pagos? En qué
  etapa de cobro vamos? … Son cosas delicadas que no deben fallar". Después
  de la revisión dijo: "arranca por el estado de cuenta y los avisos".
- **Los huecos que se encontraron:**
  - no había un historial de cada movimiento de plata, solo un "devuelto"
    total;
  - si RRHH no mandaba la cuota antes de confirmar la planilla, nadie se
    enteraba;
  - una boleta confirmada sin la cuota no avisaba;
  - si se devolvía en caja y en boleta, la app tomaba solo la mayor de las
    dos cantidades, no la suma.
- **El usuario de integración no lee pagos ni asientos** (Payment Entry,
  Journal Entry) en el ERP. Sí lee los adelantos, las boletas y los Salarios
  Adicionales.

**Decisión.**
- **Estado de cuenta** (tabla `adelanto_movimiento`): cada movimiento con
  la mejor fecha conocida y una clave que impide anotarlo dos veces.
  - **Pago:** la fecha en que el ERP cambió el adelanto a "Paid" (su
    `modified`, leído en la zona de la empresa).
  - **Cuota mandada:** al mandarla desde Descuentos del mes.
  - **Cuota descontada:** cuando aparece en una boleta confirmada, con la
    fecha y el número de la boleta.
  - **Devolución en caja:** lo que el ERP da por devuelto, menos lo de las
    boletas con Entrada de Nómina, que el ERP ya cuenta.
  - **Cuota fuera de la boleta:** se mandó pero la boleta se confirmó sin
    ella.

  Sin ERP también se anota lo que RRHH marca a mano, con su nombre.
- **Lo devuelto es caja más boletas.** Antes se tomaba la mayor de las dos
  cantidades.
- **El estado de cuenta se compara con el adelanto.** Si no cuadra al
  centavo, el detalle lo dice en rojo ("No cuadra: … hay que revisarlo con
  el ERP").
- **Avisos de cobro** (`DescuentosService.avisos`):
  - **Sin mandar:** un anticipo o préstamo pagado cuya cuota del mes no se
    mandó, con la boleta sin confirmar.
  - **Fuera:** la boleta del mes ya se confirmó sin la cuota.
    - Si no se mandó, la cuota pasa sola a la planilla siguiente.
    - Si se mandó y no entró, el registro queda "fuera". Deja de contar como
      cobrado, así vuelve al mes siguiente, y el aviso dice qué Salario
      Adicional anular en el ERP.
  - Se ven arriba en Descuentos del mes.
- **Control de cobros de cada día** (`CobrosAvisosService`, desde las 8 de
  la empresa; también `POST /descuentos/cobros/revisar`):
  - lee el ERP, así los pagos y las devoluciones quedan al día aunque nadie
    abra la pantalla;
  - revisa el mes anterior y el actual, y avisa en la campana a quien maneja
    los descuentos:
    - **"Descuentos por mandar":** una vez por día, cuando ya hay borradores
      de la planilla, en los últimos 5 días del mes o si el mes ya pasó;
    - **"Una boleta salió sin descontar":** una sola vez por cuota.
  - Los avisos llevan a Descuentos del mes en ese mes (`?mes=`).

**Implementación:**
- **dominio:** `estadoDeCuenta`, `cuadra` y `mesTexto` (`adelantos/cuenta.ts`),
  e `instanteDesdeErp`;
- **base:** migración `20261007120000_adelanto_movimiento`;
- **API:**
  - `ErpAdelantosService.refrescar` anota el estado de cuenta en lote;
  - `ErpnextCliente.adicionalesEnBoleta` trae la fecha de la boleta y si tuvo
    Entrada de Nómina;
  - `DescuentosService.calcular` (sin sesión), `avisos` y `registrarFuera`;
  - `CobrosAvisosService`;
- **web:**
  - "Estado de cuenta" en el detalle del anticipo o préstamo;
  - los avisos en Descuentos del mes;
  - los avisos `cobros_sin_mandar` y `cobro_fuera` en la campana.

**Verificado en 8083 contra `gemmatex-dev` (`cobros-f1.js`, 23/23).**
- Un préstamo de 1.000 en 2 cuotas, pagado.
- **Septiembre:**
  - el aviso de "sin mandar", que no se repite el mismo día;
  - el borrador, la cuota mandada (programada) y la confirmada (debe 500).
- **Una devolución de 200 en caja:** debe 300, cuadra.
- **Octubre:**
  - la última cuota se achica a 300;
  - la boleta confirmada sin ella avisa una sola vez;
  - "Mandar" no la mete.
- **Las pantallas:** el estado de cuenta y el aviso arriba en Descuentos.
- Solo se armaron boletas de Jhammil; el borrador de octubre de Jose Luis no
  se tocó.
- También pasan `adelanto-erp.js` (18/18), `adelantos-7b.js` (61/61),
  `solicitudes-f3.js` (21/21) y el dominio (185).

**Pendiente (de la revisión):**
- el control de cada noche con montos (hoy cuenta documentos);
- el aviso de una baja con deuda;
- llevar las pruebas al repositorio;
- en el ERP, que la Planilla del mes haga el asiento y el permiso de
  anular.

## ADR-065 · Integraciones: "Solicitudes al ERP" en una sola sección (2026-10-07)

**Contexto.**
- El usuario buscó dónde prender el envío de anticipos al ERP y encontró la
  sección 5 (permisos). La de adelantos era la 9, al final de la pantalla.
- **Lo que pidió:** "podríamos también poner solicitudes … así englobaría
  permisos, vacaciones, préstamos y anticipos"; después, "sí, ármala así con
  el botón prender todo".

**Decisión.**
- **"5 · Solicitudes al ERP"** junta lo que eran tres secciones, cada parte
  con su casilla:
  - **Permisos y vacaciones:** licencias (era la 5);
  - **Saldos de vacaciones:** la asignación de cada persona (era la 6);
  - **Anticipos y préstamos:** "Adelanto de empleado" para que Finanzas pague
    (era la 9).
- **Una casilla por parte, no una sola:** cada parte necesita algo distinto
  en el ERP (tipos de licencia; rol "Expense Approver" y cuenta de
  anticipos). En producción no conviene prender los anticipos antes de que
  contabilidad los tenga listos.
- **"Prender todo"** prende las tres con una sola confirmación que dice qué
  pasa en cada una. Si todo está prendido, el botón queda deshabilitado.
- **Renumeración:** "Envíos del contacto" pasa a ser la 6 y "Control" la 7.
  Los textos de la app y las guías dicen los números nuevos.
- **La configuración guardada no cambia;** las casillas siguen siendo las
  mismas (`permisos`, `vacaciones`, `adelantos`).
- **La descripción de "Anticipos y préstamos" aclara** que se manda en el
  momento de aprobar: lo aprobado con la casilla apagada queda solo en la
  app. Así le pasó al pedido Nº 85 del usuario en 8083.

## ADR-066 · App del celular y marcar fuera de la oficina con foto y ubicación (2026-10-09)

**Contexto.**
- Quien trabaja en la calle (asesores comerciales, servicio técnico) no
  tiene biométrico. El origen `movil` estaba reservado desde ADR-035 y la
  propuesta quedó en `docs/29_MARCAR_FUERA_DE_LA_OFICINA.md`.
- **Lo que decidió el usuario:** la marca cuenta al instante; un celular por
  persona ("¿IMEI? ¿y si cambia de celular?"); sin señal no se marca; la foto
  se guarda 90 días. Después pidió "prepara para usar la API, para una app
  [Flutter] con todos los módulos ya hechos y que se pueda navegar fácilmente".

**Decisión.**
- **Sesión de la app:** `POST /auth/movil/login` devuelve un token para
  `Authorization: Bearer` (sin cookie). La sesión dura 30 días y se renueva
  con el uso (`SESSION_TTL_MOVIL_DIAS`). La web sigue con su cookie de 72 h.
  `SessionGuard` acepta las dos.
- **Celular registrado, sin IMEI:** las apps no pueden leer el IMEI (Android
  10+ y iOS). La app crea un identificador y un secreto al instalarse y los
  guarda en el almacenamiento seguro del celular; el servidor guarda el
  sha256 del secreto (tabla `celular`). La sesión queda ligada al celular.
  - El primero de cada persona queda activo solo.
  - Otro celular entra a la app pero no marca. Para cambiar, la persona lo
    pide desde el nuevo con un motivo y RRHH lo aprueba: el anterior queda
    dado de baja. Reinstalar la app es un celular nuevo.
  - Un celular dado de baja no vuelve a quedar activo solo.
- **Marcar (`POST /marcas-fuera`), permiso `marcas.fuera` por persona:**
  - selfie con la cámara, ubicación, precisión y si Android avisa que es
    simulada; la hora la pone el servidor;
  - cuenta al instante: crea la `marcacion` (origen `movil`) que usan el
    motor, los descuentos y el ERP; aparte queda el respaldo en `marca_movil`;
  - **alertas, sin bloquear:** ubicación simulada, poco precisa (más de
    200 m), vieja (más de 2 min), salto imposible (más de 150 km/h desde la
    anterior, descontando la precisión de las dos) y celular compartido.
    Con alertas se avisa en la campana a quien revisa;
  - un doble toque (menos de 60 s) no marca dos veces; desde la web no se
    marca afuera.
- **Revisión:** la cadena de mando de la persona (como los permisos) y quien
  tenga `marcas.fuera.revisar` (RRHH y admin de fábrica). Aceptar la deja
  firme; rechazar con motivo borra la `marcacion` (el día se recalcula y la
  marca sale del ERP con el mecanismo de siempre) y avisa a la persona. Nadie
  revisa las suyas. Web: "Marcas de afuera", con la pestaña "Celulares" para
  RRHH.
- **Privacidad:** la foto la ven la persona y quien la revisa, y se borra a
  los 90 días (las ya revisadas). La ubicación se toma solo al marcar. Al ERP
  van la latitud y la longitud en el Employee Checkin (`device_id`
  "SUC · fuera de la oficina"); la foto no.
- **La app (`apps/movil`, Flutter):** riverpod, go_router, dio y
  almacenamiento seguro, como la app de productos de la empresa. Cinco
  pestañas: Inicio, Asistencia, Solicitudes (con la bandeja para aprobar),
  Agenda y Más (anuncios, avisos, perfil, vacaciones, marcas de afuera y
  celulares). La administración queda en la web. Sin push todavía: los
  avisos se consultan cada minuto con la app abierta.
- **Lo que una app no asegura:** una ubicación inventada en un celular que
  no avisa, o la foto de una foto. Lo cubren las alertas y la revisión del
  jefe; si aparecen abusos, el paso siguiente es Play Integrity en Android.

Migración `20261009120000_app_movil`. Guías: `docs/29` (cómo funciona) y
`docs/30` (la API para la app).

**Ampliación (2026-10-09): la web es la principal.** El usuario pidió que la
web muestre lo de los celulares y "en las fichas de cada empleado la marca de
hoy, con foto y ubicación, aprobadas también desde aquí por el jefe. No solo
en la app".
- La ficha de cada persona (Reportes y Empleados) abre con "Marcas de hoy y
  celular": todas las marcas de hoy, las del celular del periodo con su foto
  y su mapa, y desde qué celular marca. Su jefe y RRHH aceptan o rechazan ahí;
  la ficha diaria de abajo no cambia y el panel no sale al imprimir.
- RRHH da o quita el permiso `marcas.fuera` desde la ficha o desde
  Marcas de afuera → Celulares, que ahora va persona por persona. Es una
  excepción por usuario de ADR-029, con su auditoría; nadie se cambia la
  suya.
- El menú y el Inicio cuentan las marcas por revisar y los cambios de celular
  pedidos; Mi perfil dice desde qué celular marca la persona; el kardex
  muestra el permiso, los cambios de celular y las marcas rechazadas.
- "Si marco con la app, que se ponga en celeste claro o azul Gemmatex, para
  hacer notar que merece revisión y autorización": toda hora del celular
  lleva el ícono y va en azul Gemmatex mientras falta revisarla y en celeste
  cuando se aceptó (ficha, impresa y en Excel, Mi asistencia, Timesheet,
  Últimas marcaciones). El reporte trae `delCelular` por día para eso.

## ADR-067 · La app del celular con el diseño de la maqueta (Instagram) (2026-10-09)

**Contexto.** El usuario pidió "la parte de anuncios como Instagram" y pasó
una maqueta (`maqueta-app-celular.html`: Inicio con historias y feed,
historia "Mi día" y perfil) "de referencia para el estilo mejorado". Aprobó
las librerías propuestas, y para abrir el reglamento eligió `path_provider` +
`open_filex`.

**Decisión.**
- **Navegación de la maqueta:** Inicio, Agenda, Marcar (botón azul al centro),
  Solicitudes y Perfil, con íconos sin texto. "Asistencia" pasa a Perfil
  ("Mis fichajes" y la cuadrícula del mes) y "Más" al menú del perfil. El
  botón del centro abre Marcar a quien marca afuera; al resto, "Mi día".
- **Inicio:**
  - historias (Mi día, Cumpleaños, Eventos, Vacaciones, Mi equipo, Reglamento)
    con anillo de color hasta que se ven; lo visto se guarda en el celular por
    su "firma" (si llega algo nuevo, se vuelve a colorear);
  - "Llegaste 08:52 · 12 min tarde" y lo que espera mi aprobación;
  - el muro de anuncios como Instagram: carrusel cuadrado con el encuadre del
    autor, doble toque para el corazón, mantener apretado para las 8
    reacciones, comentarios en una hoja, compartir y "Asistiré" (lo agrega a
    la agenda). Un anuncio sin foto se ve como tarjeta de color.
  - se carga de a 10 y marca como visto lo que aparece en pantalla.
- **Publicar desde la app ("+")** para quien ya puede en la web, con hasta 4
  fotos; la app arma la foto chica del muro.
- **Perfil:** cifras del mes, datos, destacados y pestañas Asistencia
  (cuadros de colores), Permisos y Vacaciones.
- **Sin inventar funciones:** el "Guardar" de los anuncios no está (la API no
  lo tiene); "Contrato" y "Certificados" son "Documentos" (los requisitos del
  legajo). La API no cambia.
- **Estilo:** letra Nunito Sans incluida en la app (licencia OFL) y los colores
  de la maqueta.

Librerías nuevas: `cached_network_image`, `visibility_detector`,
`flutter_image_compress`, `share_plus`, `path_provider`, `open_filex`.

## ADR-068 · Contabilidad acepta y paga los anticipos en el ERP (2026-10-10)

**Contexto.**
- **Lo que pidió el usuario:** "que contabilidad realice y acepte los pagos
  desde el ERP", con "los asientos de nuestro plan de cuentas", en la app del
  ERP (`erp-gemmatex`, `gemmatex_inventory`). Primero en Contabilidad; después
  lo movió a **Gastos y Presupuestos → Solicitudes de pago**.
- En `main` del ERP el Desk de ERPNext quedó cerrado salvo para dos cuentas:
  Finanzas ya no podía pagar con el botón "Pago" del adelanto.
- Plan previo en el ERP: `docs/ANTICIPOS_PRESTAMOS.md` y el informe para
  contabilidad del 07/10.

**Decisión (del usuario).**
- Cuentas separadas, con el trabajador como tercero: adelanto **1010211002
  ANTICIPO DE SUELDOS Y SALARIOS**, préstamo **1010205001 CUENTAS POR COBRAR AL
  PERSONAL**, las dos "Por cobrar". Se deja la 1610.
- Contabilidad **acepta** (u observa con nota, o rechaza con motivo: se anula) y
  **después paga**, solo desde las cajas y bancos que ella define.
- **En el ERP** (commits `df053a3` y `dd8988a` en `rrhh-completo`): campos en el
  Employee Advance, cuenta por tipo, aceptar, pagar (Payment Entry entero, una
  vez), devolución, estado de cuenta, y el bloqueo de pagar lo no aceptado.
- **En asistencia (C1 y C1b):**
  - al aprobar se mandan `custom_gx_kind`, `custom_gx_installments`,
    `custom_gx_installment` y `custom_gx_request`;
  - se leen `custom_gx_finance_status`, `custom_gx_finance_note` y
    `custom_gx_paid_on`, que es la fecha real del pago;
  - columnas `erp_contabilidad` y `erp_contabilidad_nota` (migración
    `20261010120000_adelanto_contabilidad`);
  - Solicitudes, el detalle, la campana (`adelanto_contabilidad`) y la app del
    celular dicen "Espera a Contabilidad", "Observado por Contabilidad",
    "Aceptado, falta pagar" o "Rechazado por Contabilidad";
  - un ERP sin esos campos sigue funcionando como antes: la lectura reintenta
    sin ellos.
- **Reparto con la app de RRHH del ERP** (sesión ERP-CAMBIOS):
  - lo suyo: el pago de sueldos y las cargas, y los descuentos de inventario
    (cruces y faltantes, con plan de pagos);
  - lo nuestro: anticipos y préstamos, atrasos, faltas y sin goce.

**Pendiente.**
- Fase 3: el asiento de la planilla, con una línea por anticipo que lo cite.
  Tiene que salir junto con el cambio de asistencia que lee el saldo del ERP.
- El usuario de integración en el ERP: gemmatex-dev se reemplazó el
  2026-10-10 por una copia de producción y lo perdió.

**Agregado el 2026-10-12: la sincronización con la planilla del ERP.**
- **Lo que pidió el usuario:** "que contabilidad tenga listo todo para
  aprobar … todo con descuentos, faltas y demás"; después, "no aceptes a
  ciegas". Se repasó lo decidido:
  - los descuentos los decide RRHH (ADR-061);
  - contabilidad aprueba el pago de los anticipos y el asiento de la
    planilla;
  - una falta son 2 días de sanción con el día no trabajado incluido
    (art. 45).
  Se descartó que contabilidad apruebe los descuentos.
- **Reparto con ERP-CAMBIOS** (el plan lo revisó asistencia):
  - el asiento de la planilla separa una línea por cuota (a nombre del
    trabajador, citando el anticipo) y las multas (cuenta "Multas al
    personal", la elige contabilidad);
  - la planilla resta sola los días sin goce y las suspensiones
    (`custom_gx_unpaid_days`);
  - su setup crea los 4 componentes y el permiso de anular un Salario
    Adicional;
  - la lista de feriados la sigue creando asistencia.
- **Asistencia:**
  - lee el estado de cada anticipo del ERP
    (`staff_advances.integration_status`, contrato E2): pagado y fecha,
    devoluciones, cuotas en boletas y saldo. Así no cuenta dos veces cuando
    el asiento de la planilla cite el anticipo;
  - con un ERP sin ese método, deduce como antes;
  - cuenta los días sin goce con la regla del mes de 30
    (`diasSinGoceMes30`);
  - lee las suspensiones
    (`rrhh.discipline.integration_suspensions`) y no las toma como falta;
  - avisa si la boleta restó otros días.

**Agregado el 2026-10-12: avisos de cada movimiento de plata.**
- **Lo que pidió el usuario:** "Revisar y tener alertas de cada pago y
  descuento. Estamos manejando dinero aquí, mucho cuidado."
- **Antes de creerle al ERP,** la app revisa cada documento:
  - tiene que ser de la misma persona (la que recibió el envío) y tener en
    el motivo la marca de la misma solicitud;
  - si no coincide, o el documento ya no está, la app no toca nada: no lo
    da por anulado ni toma pagos de ahí;
  - avisa a RR.HH. y a los admin (`adelanto_erp_distinto`).
  Hace falta porque el ERP local se restauró de una copia y volvió a
  numerar los anticipos: otro documento con el mismo nombre no puede mover
  la plata de nadie.
- **Cada pago, devolución y cuota descontada nueva** se avisa:
  - a la persona (`adelanto_movimiento`), con lo que le queda por devolver.
    El aviso del pago le pide avisar a RR.HH. si no lo recibió;
  - a RR.HH. (`adelanto_movimiento_rrhh`); las cuotas de un mes van en un
    solo aviso.
  Se avisa solo lo que se anotó en ese momento (`createManyAndReturn`), así
  dos lecturas a la vez no avisan dos veces.
- **Si el estado de cuenta no cuadra** con el anticipo (lo pagado menos lo
  devuelto, al centavo):
  - se avisa a RR.HH. y a los admin (`adelanto_no_cuadra`), una vez por
    cada diferencia;
  - Descuentos del mes no manda su cuota hasta revisarlo.
- **El control de cobros de cada día** suma tres avisos a RR.HH., una vez
  por mes y grupo de personas:
  - descuentos que no llegaron al ERP o no se pudieron cambiar, de quien
    tiene la boleta abierta (`descuentos_con_error`);
  - sanciones por atrasos o faltas que una boleta confirmada no tiene: no
    se mandaron, o se mandaron y no entraron (`sanciones_fuera`);
  - boletas con otros días sin goce que la app (`boleta_dias_distintos`).
- Los avisos los manda `AvisosPlataService` (en `ErpModule`).
- **El valor del día como la boleta:** cada día de sanción vale el
  `day_value` de `gemmatex_inventory.rrhh.payroll.api.integration_day_values`
  (básico más antigüedad del mes completo, ÷ 30, medio centavo para arriba;
  `montoPorValorDia`). Quien no está en la respuesta no tiene boleta ese mes,
  y no se le manda nada. Un ERP sin el método: sueldo de la ficha ÷ 30.
- **Solo se cae a lo de antes si el ERP no tiene el método** (`sinMetodo`:
  el texto de Frappe "Failed to get method…"). Cualquier otro error, aunque
  sea el mismo 417:
  - el estado de los anticipos no se deduce: no se toca nada;
  - las boletas o las suspensiones sin leer frenan "Mandar a la planilla".

**Agregado el 2026-10-12: quién paga, la observación y el recibo.**
- **Dónde se paga:** el usuario confirmó que solo en Tesorería y Cajas →
  Pagos ("Anticipos al personal"). Gastos y Presupuestos → Solicitudes de
  pago queda para aceptar, observar, rechazar y ver el estado de cuenta. Así
  nadie lo hace todo: RRHH aprueba, contabilidad acepta, Tesorería paga.
- **"Observado" ya no queda colgado:** RRHH lo responde desde la solicitud
  (`POST /adelantos/:id/responder`, no el suyo). La respuesta va al ERP por
  el contrato E3 (`staff_advances.integration_answer(name, request, answer,
  by)`) y vuelve a "Por aprobar". El ERP revisa que sea la misma solicitud;
  la misma respuesta otra vez no cambia nada, y si contabilidad ya decidió o
  ya se respondió otra cosa, lo rechaza con un mensaje que RRHH ve. La
  respuesta queda en el adelanto (`rrhh_respuesta`, migración
  `20261012180000_adelanto_respuesta_rrhh`) y en la auditoría; si
  contabilidad lo vuelve a observar, se borra para responder de nuevo.
- **El recibo:** con el anticipo aceptado (o ya pagado, como copia), la
  persona y RRHH imprimen desde la solicitud la hoja "Recibo de anticipo de
  sueldo" o "de préstamo al personal": monto en letras (`montoEnLetras`),
  cuotas, la autorización de descuento por planilla y de lo que falte en la
  liquidación, y las firmas de quien recibe y de Tesorería. Tesorería la
  exige como adjunto para pagar un anticipo (lo hace el ERP). El texto de la
  autorización lo tiene que revisar RRHH.
- Los textos de la app dejan de decir "Finanzas lo paga": contabilidad lo
  acepta y Tesorería lo paga.


## ADR-069 · La app del celular nueva, con el prototipo "Agua" (2026-10-12)

**Contexto.** El usuario entregó un brief (`GEMMATEX_APP_FLUTTER.md`) y un
prototipo navegable (`prototipo_gemmatex_asistencia.html`) para "crear la
app móvil Gemmatex Asistencia en Flutter, igual al prototipo": barra
inferior "Agua + Marcar" con una gota líquida, Inicio con el hero "Mi día",
historias, muro estilo red social, Registro (Asistencia y Permisos), Nueva
solicitud en 4 pasos, Agenda, Perfil con credencial y QR, Mi cuenta y
Configuración. El brief pedía arrancar con datos de mentira ("mock") y una
capa "api" con rutas inventadas.

**Decisiones (AskUserQuestion del 2026-10-12).**
- **App nueva, pero con nuestra API.** Un proyecto aparte, `apps/movil-v2`,
  que reemplaza a `apps/movil` cuando esté completa. Sin mock: cada
  pantalla lee los endpoints de docs/30 (`/api/v1`, token Bearer, celular
  registrado), igual que la app actual. Mismo `applicationId`
  (`bo.com.gemmatex.gemmatex_asistencia`): al instalarla reemplaza a la
  anterior en el celular.
- **Lo que el backend no tiene, afuera** salvo lo que no necesita backend:
  se incluyen la **huella** (al marcar y al abrir la app, `local_auth`),
  los **recordatorios locales** de entrada y salida
  (`flutter_local_notifications` + `timezone`, en la zona de la empresa) y
  el **QR de la credencial** (`qr_flutter`, con el código del empleado).
  Quedan pendientes: cola de marcas sin internet, justificar un retraso,
  exportar el mes a PDF, saludos de cumpleaños, boletas y contrato en
  Documentos, "Para alguien de mi equipo", guardados del muro, sesiones
  activas, "Comunicados" como filtro propio (hoy usa los fijados).
- **Paquetes:** solo los de la sección 2 del brief que esta versión usa;
  `url_launcher` (ya aprobado para la app actual) abre los PDF de
  Documentos en el navegador; `timezone` es dependencia de las
  notificaciones. Nunito Sans empaquetada. Los calendarios y el gráfico de
  barras se dibujan a mano para que queden iguales al prototipo.

**Cómo se adaptó al flujo real.**
- **Marcar** = la marca desde el celular (ADR-066): foto + ubicación, la
  hora la pone el servidor, y el jefe la revisa. No hay geocerca de la
  oficina en la API: la tarjeta de ubicación muestra la precisión. El botón
  dice qué marca toca (entrada, salida almuerzo, regreso, salida) según las
  asignaciones del día.
- **Nueva solicitud:** permiso, vacaciones, anticipo o préstamo (según
  permisos). El calendario de rango usa la anticipación de la API; el
  resumen de vacaciones sale de `/vacaciones/previa`; el máximo de un
  anticipo es `limite.disponible`. Sin "mes del primer descuento": la
  primera cuota va en la planilla del mes en que se paga (ADR-068).
- **Permisos:** una sola lista con permisos y anticipos; los pasos de un
  anticipo son Enviada → RR.HH. → Contab. → Listo.
- **Anuncios:** historias por área (`/anuncios/resumen`), filtros Para ti ·
  Comunicados (fijados) · Eventos · Míos; "Asistiré" = `POST
  /anuncios/:id/agenda`; publicar desde la app con `POST /anuncios`.
- **Agenda:** `/agenda` + cumpleaños + ausencias (jefes); crear evento o
  tarea.
- **Perfil:** credencial con QR (`GEMMATEX|empleadoId|código|nombre`),
  Resumen (vacaciones, retraso por día), Asistencia y Documentos (los PDF
  de la empresa + datos laborales).
- **Configuración:** datos personales (`PUT /mi-ficha`: correo personal,
  celular, contacto de emergencia), recordatorios, huella, tema (el modo
  oscuro queda para después), tamaño de letra.

**Estado.** Se construyó entero el 2026-10-12 y se revisó pantalla por
pantalla en el navegador a 390 de ancho contra el prototipo, con la API de
prueba. `flutter analyze` sin errores. Falta probarla en un celular real
(huella, recordatorios, cámara y ubicación no corren en el navegador).

---

## ADR-070 · Horas extra: se piden por día desde las marcas, las aprueba RR.HH. y las paga la planilla del ERP (2026-10-13)

**Contexto.** Con las marcas del reloj y las del celular (ADR-066) la app
sabe cuánto trabajó cada persona de más cada día, pero nada se pagaba:
RR.HH. cargaba las horas a mano en la planilla del ERP, sin pedido ni
constancia. El usuario pidió un flujo con control en la misma app: "no se
pagan hasta que se solicitan". La Ley General del Trabajo pone el marco:
las horas extra se pagan con el 100 % de recargo (art. 55), con tope de 2
por día (art. 50), y el trabajo en domingo o feriado con su recargo.

**Decisiones (AskUserQuestion del 2026-10-13).**
- **Se piden después, por día, desde las marcas.** La persona no escribe
  horas libres: elige un día del mes en que marcó de más y la app propone
  las horas pedibles (lo marcado, con el mínimo, el redondeo hacia abajo y
  el tope). Puede pedir menos, nunca más. Sin pedido no hay pago.
- **Aprueba solo RR.HH.** ("las solicitudes de horas extra las aprobamos
  acá"), sin etapa del jefe. Puede aprobar menos horas que las pedidas, con
  una nota. Nadie se aprueba a sí mismo.
- **Reglas y fórmula configurables** en Configuración → Horas extra, para
  admin y RR.HH. (permiso `horas_extra.reglas`): valor hora = haber básico
  ÷ días del mes (30) ÷ horas de la jornada (8); recargo en día laborable
  (100 %) y en descanso (100 %); el feriado usa el recargo propio del
  feriado; tope por día (2 h, sin tope en descanso y feriado salvo que se
  marque); mínimo que cuenta (30 min); redondeo (15 min); plazo para pedir
  (30 días). El monto que ve la persona es estimado: el ERP paga con su
  propia fórmula.
- **Al ERP con "Mandar a la planilla" de Descuentos**, no al momento de
  aprobar: RR.HH. cierra el mes en un solo lugar, que pasa a llamarse
  "Descuentos y horas extra". Van solo las aprobadas.
- **Contrato E6 con el ERP** (`gemmatex_inventory.rrhh.payroll.api.integration_overtime(year,
  month, hours)`): por persona, `hours` ponderadas para la fórmula del ERP
  (que paga cada hora al doble: laborables × 1, descanso y feriado ×
  recargo / 2), `real_hours` para la planilla del Ministerio y `lines` con
  el detalle por día (fecha, horas, tipo, factor, motivo). El ERP las guarda
  en un registro propio por persona y mes ("Gemmatex Overtime"), Nómina las
  toma como las horas extra del mes, recalcula una boleta en borrador y no
  toca una confirmada. Cada envío reemplaza el mes de esa persona. Un dato
  inválido rechaza el envío entero, por eso la app manda de a una persona.
- **Boleta confirmada: a mano en la planilla siguiente.** El contrato no
  acepta días de otro mes, así que las horas que llegan después de
  confirmar la boleta quedan "fuera" con el aviso de cargarlas a mano en la
  Nómina del mes siguiente. Si hace falta que pasen solas, hay que extender
  el contrato (pendiente con ERP-CAMBIOS).
- **Afuera por ahora:** recargo nocturno, autorización previa del jefe,
  horas extra cargadas por RR.HH. en nombre de otro.

**Cómo quedó.**
- Dominio `libs/domain/src/horas-extra` (tipos de día, factor, horas
  pedibles, valor hora, monto, horas ponderadas, plazo), permisos
  `horas_extra.pedir` (Personal) y `horas_extra.reglas` (Toda la empresa),
  tabla `hora_extra` (una fila por persona y día, con las horas marcadas,
  pedidas y aprobadas, el factor y el sueldo base del momento), módulo
  `/horas-extra` en la API.
- Web: Solicitudes → Nueva → "Horas extra" (los días del mes con horas de
  más), Mis solicitudes y la bandeja de RR.HH. con aprobar, ajustar y
  rechazar; la ficha diaria de Mi asistencia muestra "Horas de más" y
  "Pedir el pago"; "Descuentos y horas extra" con la columna, el KPI, la
  aprobación ahí mismo y las reglas; Configuración → Horas extra.
- "Mandar a la planilla" manda también las horas: `descuento_mes` con
  concepto `horas_extra` (horas ponderadas enviadas, registro del ERP
  `HR-EMP-xxxxx-AAAA-MM`), igual → "ya estaba", cambió → se reemplaza,
  boleta confirmada → "quedó fuera", sin haber básico en el ERP → "en el
  ERP, le falta el sueldo".
- App del celular (movil-v2): Nueva solicitud → Horas extra con los días
  del mes, atajo "Pedir el pago" desde un día con horas de más en
  Asistencia, tarjetas en Mis solicitudes y los avisos. No aprueba: eso es
  de la web.
- Guía: [`31_GUIA_HORAS_EXTRA.md`](../docs/31_GUIA_HORAS_EXTRA.md).

---

## ADR-071 · Un solo lenguaje en lo que ve la persona (2026-10-16)

**Contexto.** Al ordenar el Inicio aparecieron textos de distintas épocas y
maquetas: "Mis fichajes" y "No han fichado" (de las maquetas inspiradas en
Bizneo, que es español de España) junto a "Marcar" y "Marcas de afuera";
"mi gente" y "mi equipo"; "vos" en algunos mensajes y "tú" en el resto;
"RRHH" y "RR.HH." mezclados; y el menú "Equipos" para los relojes, que choca
con "mi equipo".

**Decisión (del usuario, 2026-10-16).**
- **Marcas, no fichajes:** es como se habla en Bolivia ("¿ya marcaste?") y
  como ya decía casi toda la app.
- **Mi equipo** para la gente a cargo.
- **Biométricos** en el menú para los relojes; la página sigue siendo
  "Equipos biométricos".
- **"Tú"** en todo lo que se ve, incluidos los mensajes de error de la API.
- **"RR.HH."** con puntos en todo lo que se ve.

**Cómo quedó.** Cambiados en la web, la app nueva del celular, los mensajes
de la API y los textos del dominio (por ejemplo, el aviso de saldo de
vacaciones). Para "RR.HH." se cambió solo el texto visible: el nombre del
rol, las claves y las comparaciones del código no se tocaron, y se revisó
que ningún dato guardado se compare con el texto viejo. La app vieja
(`apps/movil`) no se tocó: la reemplaza `movil-v2`. Las ADR y guías
anteriores conservan sus palabras. Las reglas están en
[`05_DESIGN_SYSTEM.md`](05_DESIGN_SYSTEM.md), sección 9.

## ADR-072 · Medición de uso de la app y la web (2026-10-17)

**Contexto.** El usuario pidió (2026-10-17) "medir el uso por usuario, para
nosotros; en la web solo para administradores: para medir uso y qué tanto está
funcionando, en qué lugar entran más, para revisión e indicadores de
desempeño". Hasta hoy solo quedaba `Usuario.ultimoLogin`, la sesión del
celular (`ultimoUso`, una vez por hora) y la auditoría de acciones de
negocio: no se sabía quién abre la app, qué pantallas usa ni qué errores ve.

**Decisión.**
- Una tabla `uso_evento` (persona, web o app, versión de la app, tipo,
  nombre, detalle, cuándo pasó y cuándo llegó). Tres tipos: `pantalla` (la
  ruta sin ids: `/permisos/:id`), `accion` (`marcar`, `solicitud.enviar`,
  `solicitud.aprobar`, `anuncio.reaccion`, `historia.ver`...) y `error` (un
  pedido a la API que falló por el servidor o la red: `GET /agenda` ·
  `HTTP 503` o `sin conexión`; los 4xx son del usuario y no cuentan).
- Cada cliente acumula y manda por lotes a `POST /uso`: la app cada minuto,
  al llegar a 50 y al irse a segundo plano (antes guarda la cola por si el
  sistema la cierra); la web cada minuto, al esconder la pestaña y al
  cerrarla (`sendBeacon`). La sesión dice si es web o app; la app agrega su
  versión.
- Se guarda un año; un job diario borra lo más viejo.
- Permiso nuevo `uso.ver`, fijo solo para el admin (como `sueldos.ver`):
  nadie más puede verlo ni por ajustes. Pantalla: Configuración → Uso, con
  el período (7, 30 o 90 días), personas activas hoy / 7 días / 30 días (app
  y web), cuántas cuentas tienen la app en el celular, personas por día,
  pantallas más abiertas, qué hacen, errores que vieron, por área, versiones
  de la app y persona por persona (último acceso en la app y en la web, días
  activos, lo que más abre, versión y celular).
- Solo se guarda el nombre de la pantalla o de la acción: nunca lo que la
  persona escribió, ni su ubicación, ni el contenido de lo que miró.

**Consecuencias.** Un evento por pantalla abierta y por acción: unos miles
de filas por mes, con índices por empresa y por persona. Si una pantalla
nueva aparece en el cuadro con su ruta cruda, falta ponerle nombre en
`uso-config.ts`. Las acciones de la web todavía no se registran (solo
pantallas y errores); se suman cuando haga falta. Guía de la API para la app
en [`30_API_APP_MOVIL.md`](30_API_APP_MOVIL.md), sección 12.

**Nota (2026-10-23).** Entre el 17 y el 23 de octubre la web no registró uso:
el shell llamaba `inject(UsoService)` dentro de `ngOnInit`, que no es contexto
de inyección (NG0203), y el error cortaba también la carga de la marca de la
empresa al recargar la página (el isotipo "GX" volvía al PNG de fábrica).
Arreglado inyectando el servicio en un campo del componente. Los eventos de la
web empiezan desde el despliegue de ese arreglo; los del celular no se vieron
afectados.

## ADR-073 · La app del celular v2.5: la sesión no se pierde, saludo, Inicio del prototipo V2 y Equipo por rol (2026-10-17)

**Contexto.** El usuario pasó la especificación V2 (`~/Documents/APP-ASISTENCIA/V2/`)
con dos quejas de fondo: "al salir de la app se pierde la sesión y hay que
volver a escribir usuario y contraseña" y que el jefe y RR.HH. no tienen
dónde ver a su gente desde el celular. Además pidió la huella al abrir, el
saludo del día, el Inicio centrado con la jornada en vivo, Mis vacaciones con
calendario, la credencial con brillo y "marcas" en todo lo nuevo (ADR-071).

**Decisión.**
- **La sesión queda guardada en el celular** (token y lo que la API dijo del
  usuario). Se entra al instante, aunque no haya internet, y `/auth/me` se
  relee por detrás. Solo un **401** del servidor pide la contraseña; un
  reinicio, un 502 o un certificado raro ya no cierran la sesión (eso era lo
  que la "perdía": la app borraba el token con cualquier error). No hace
  falta refresh token: la sesión de la app ya se renueva sola con el uso
  (30 días, ADR-066).
- **La puerta de entrada** (`features/bienvenida`): con la sesión guardada,
  al abrir la app o al volver después de 5 minutos en segundo plano se pide
  la huella (o el PIN / patrón del celular; prendida por defecto y se
  pregunta tras el primer ingreso); después el saludo del día (hora, "Buenas
  tardes, Nombre", "Llegaste a las… tienes N solicitudes por aprobar…",
  olas de agua) y recién la app. Mientras la tapa está puesta la app de abajo
  no anima, así el Inicio entra suave y sus números suben cuando se ve.
- **Inicio** como el prototipo V2: hero centrado, la hora de llegada cuenta
  hacia arriba, retraso en una frase, jornada en vivo con anillo, Mis
  vacaciones con el calendario del mes, tarjeta de equipo por rol, entrada
  suave de cada sección y ondas azules al tocar.
- **Equipo / Mi equipo** (`/equipo/*`, módulo `equipo`): RR.HH.
  (`reportes.ver`) ve a toda la empresa desde el botón central "Equipo"; un
  jefe ve solo a su equipo según el organigrama (como la Agenda), en la
  pestaña "Mi equipo" de Registro. En vivo, Por día y Semana, con la hoja de
  cada persona y "Recordarle marcar" (aviso en la campana; no hay push). Los
  números salen del motor de reportes: los mismos que la web. Sin "fichajes":
  Marcaron, Sin marcar, Ver marcas.
- **Credencial** con brillo e inclinación y la hoja "Código de acceso" con un
  QR que se renueva cada 10 s. Es visual: portería todavía no lo valida; si
  hace falta, el código pasa a firmarlo la API.
- **Anticipos y préstamos** en Nueva solicitud: el tipo que no se puede pedir
  se ve al 60 % con "Bloqueado" y el motivo (de `/adelantos/mio` y, con
  ADR-074, de las reglas de RR.HH.).
- Los videos de YouTube de los anuncios se abren en la app de YouTube (sin
  librería nueva, decisión del usuario).

**Consecuencias.** Lo que la app todavía no hace: descargar el Excel del día
(está en la web), "Ver marcas" y "Editar horario" de otra persona (web), la
fuente Nunito Sans Light para el reloj del saludo (va en 400 hasta que se
baje). Guía de la API en [`30_API_APP_MOVIL.md`](30_API_APP_MOVIL.md),
secciones 12 y 13.

## ADR-074 · Reglas de RR.HH. para anticipos y préstamos, detrás de un permiso apagado (2026-10-17)

**Contexto.** La especificación V2 pide que RR.HH. configure anticipos y
préstamos (abierto o cerrado, días del mes, antigüedad, cuotas, topes,
bloqueos por persona) y que la app muestre "Bloqueado" con el motivo. Hoy
las reglas están fijas en el código (90 días, 12 cuotas) y el tope lo da el
finiquito (ADR-059, ADR-062). El usuario pidió "adaptar al flujo actual y
como el prototipo, las dos; de esto hablamos más; que se vea con cierto
permiso y no; cuando esté listo poder habilitarlo".

**Decisión.**
- Las reglas **se suman** al tope del finiquito, no lo reemplazan
  (`ReglasFinanzas` en `libs/domain`, guardadas en `ajuste.finanzas`).
  Anticipo: abierto, días del mes, cuántos por mes, antigüedad, máximo como
  % del sueldo y tope en Bs. Préstamo: abierto, cuotas máximas, antigüedad,
  cuota máxima como % del sueldo, monto máximo, solo uno activo. Mensaje
  cuando está cerrado y bloqueos por persona con motivo.
- **Dos llaves:** el permiso `finanzas.reglas` (Sistema) muestra la pantalla
  —web Configuración → Préstamos y anticipos, app Configuración— y **nadie lo
  tiene** hasta que el admin lo dé en Permisos; y dentro, "Aplicar estas
  reglas" (`activas`) hace que manden. Apagadas, todo sigue como siempre.
- `GET /solicitudes/elegibilidad` (y `elegibilidad` en `/adelantos/mio`)
  dice qué puede pedir cada persona y por qué no; la app y la web lo muestran
  antes de pedir y la API lo vuelve a revisar al recibir el pedido.
- Cada cambio queda en la auditoría (`finanzas.reglas`).

**Consecuencias.** Hasta que se prenda, no cambia nada para nadie. Cuando se
converse, falta decidir los valores de arranque y quién tiene el permiso. El
porcentaje del sueldo usa el sueldo del ERP (el mismo del finiquito); sin ERP
esos dos límites no aplican.

## ADR-075 · Anuncios con encuesta, lectura obligatoria y guardados, en la web y en la app (2026-10-17)

**Contexto.** La especificación V2 de la app pide el muro "Hilos + Actual"
con cinco tipos de anuncio (texto, foto, video de YouTube, evento, encuesta),
anuncio fijado con lectura obligatoria, "Nuevo", reacciones al mantener,
comentarios en hoja, eventos completos y guardados. El usuario decidió
"todo ahora", y como la web es la principal (ADR-067), lo que se suma a la
app se suma también a la web.

**Decisión.**
- **"Fijado" y "lectura obligatoria" no son tipos**: son opciones de cualquier
  anuncio. `Anuncio.lecturaObligatoria` + tabla `anuncio_lectura` ("confirmo
  que lo leí"); el anuncio muestra "Leído por X de Y" y "Confirmar lectura".
  La audiencia es la misma de "quién lo vio": toda la empresa o el área.
- **Encuesta**: tablas `anuncio_opcion` (2 a 5) y `anuncio_voto` (un voto por
  persona, se cambia hasta el cierre; `encuestaCierra` opcional). Las
  opciones se pueden editar mientras nadie haya votado. Se vota con
  `POST /anuncios/:id/voto`; la respuesta trae las barras (%).
- **Guardados**: tabla `anuncio_guardado`, `POST /anuncios/:id/guardar`
  (alterna) y el filtro `guardados`.
- **Video**: sigue siendo el enlace de YouTube en el texto (como ya hacía la
  web): la app muestra la miniatura 16:9 y abre YouTube con `url_launcher`;
  sin librería nueva (decisión del usuario). No hay `tipo` en la base: lo
  que tiene cada anuncio sale de sus datos (fotos, evento, encuesta, enlace).
- **"N van"**: cuántos sumaron el evento a su agenda (`van` en el DTO).
- La app pasa al muro "Hilos + Actual": cabecera con "Nuevo", cuerpo con
  sangría, "Ver más", medio redondeado (foto 4:3, video 16:9), evento con
  cuenta regresiva, encuesta, ♥ 💬 ➤ 🔖, "N reacciones · N respuestas", la
  última respuesta colgando, la píldora "↑ N anuncios nuevos", el separador
  "Ya viste los nuevos", reacciones al mantener el corazón y el corazón del
  doble toque.

**Consecuencias.** La web muestra lo mismo en la tarjeta del muro (bloque de
lectura obligatoria, encuesta, botón Guardar, filtro Guardados) y el editor
las crea. El tablón del Inicio (web y app) solo señala que hay encuesta y
manda al muro. Migración `20261017180000_anuncios_tipos`. Guía en
[`21_GUIA_ANUNCIOS.md`](21_GUIA_ANUNCIOS.md) y, para la app,
[`30_API_APP_MOVIL.md`](30_API_APP_MOVIL.md) sección 15.

## ADR-076 · Lo que cada persona ve de sí misma mientras se regulariza: ni el saldo de vacaciones ni los meses anteriores de asistencia (2026-10-19)

**Contexto.** El saldo de vacaciones se calcula con duodécimas (ADR-060) y
los saldos cargados todavía no están regularizados con RR.HH.: mostrarle a
cada persona un número que después puede cambiar es un problema legal. El
usuario pidió que "el saldo solo sea visto por admins y RR.HH., hasta que
esté regularizado", y lo mismo con la asistencia: "solo admin y RR.HH.
pueden ver anteriores; trabajadores que vean solo el mes actual; agenda
todo normal".

**Decisión.**
- **Dos permisos nuevos del grupo Personal** (ADR-029), de fábrica solo para
  RR.HH. y el admin, que se abren por rol o por persona desde Configuración
  → Permisos, sin desplegar nada:
  - `vacaciones.saldo` — ver el saldo propio. Sin él, `GET /vacaciones/mias`
    (y `/vacaciones/:id` del propio) llega con `saldoVisible: false` y sin
    ningún número del saldo: ni `saldo`, `saldoConDuodecimas`, `ganados`,
    `proporcionalEnCurso`, las alertas, el libro gestión por gestión ni los
    ajustes que lo mueven. Quedan las vacaciones gozadas (cada una con sus
    fechas y su documento), `tomados`, la fecha de ingreso y la gestión en
    curso. La previa (`GET /vacaciones/previa`) sigue frenando por saldo,
    pero sin `saldoActual`/`saldoDespues` y con el texto "Pides más días de
    los que tienes disponibles… Cuántos te quedan, lo informa RR.HH." (el
    dominio recibe `sinSaldo`). RR.HH. (`vacaciones.gestionar`) ve todo de
    todos, como siempre.
  - `asistencia.historial` — ver la asistencia propia de meses anteriores.
    Sin él, `GET /mi-asistencia` recorta `desde` al 1 del mes en curso (en
    la zona horaria de la empresa) y devuelve `desdeVisible`; un rango
    entero anterior vuelve con `empleado: null`; `GET /mi-asistencia/dia` de
    un día anterior da 403 "Los días de meses anteriores los ve RR.HH.".
- **Web:** Inicio (Mis vacaciones), Permisos y vacaciones (Tus vacaciones y
  Mis vacaciones), Nueva solicitud y la hoja del kardex muestran "El saldo
  de vacaciones lo informa RR.HH." y solo lo gozado; Mi asistencia apaga la
  flecha "Mes anterior" y no pide el mes previo para la variación.
- **App:** las mismas pantallas (Inicio, Perfil, Registro → Permisos, Nueva
  solicitud) leen `saldoVisible`, y la flecha hacia atrás de Registro →
  Asistencia se apaga sin `asistencia.historial`.
- **Sin cambios:** Reportes y Equipo de los jefes (ven a su gente con
  `reportes.ver`, cualquier mes), la Agenda y lo que RR.HH. ve de todos.

**Consecuencias.** Cuando los saldos estén regularizados, el admin prende
`vacaciones.saldo` (y `asistencia.historial`, si quiere) para trabajador y
jefe de área en Permisos y todo vuelve a verse. Una app vieja (v2.5.0)
contra la API nueva mostraría "0 días disponibles": hay que instalar la
v2.5.1. Una persona que ya tenía un ajuste por usuario no cambia: los
ajustes son sobre la fábrica del rol.

## ADR-077 · Push al celular con Firebase (2026-10-19)

**Contexto.** Los avisos de la campanita (anuncio nuevo, permiso aprobado,
"recuérdale marcar"…) solo se veían con la app abierta; los recordatorios de
marcar que ya sonaban son alarmas locales del propio celular. El usuario pidió
que los avisos lleguen con la app cerrada y preguntó qué cambia con Firebase:
en Android, la única vía confiable es Firebase Cloud Messaging (nuestra API le
entrega el mensaje a Google y Google despierta el celular).

**Decisión.**
- **Firebase solo para mensajes:** proyecto `gemmatex-asistencia`, sin
  Analytics, plan gratis. `google-services.json` va en
  `apps/movil-v2/android/app/` pero **fuera del repo** (`.gitignore`; copia
  en `~/Documents/APP-ASISTENCIA/firebase/`). La cuenta de servicio (la
  credencial con la que la API manda) vive fuera del repo y la apunta
  `FIREBASE_CREDENCIALES` en el `.env`; vacía = push apagado y todo sigue
  como antes.
- **API sin librerías nuevas:** `apps/api/src/push/fcm.ts` firma el JWT con
  la clave de la cuenta de servicio, lo cambia por un token de acceso (una
  hora) y manda por la API HTTP v1. Un planificador (`PushService`, cada
  10 s) toma los avisos de `notificacion_outbox` (canal inapp, estado
  enviado, `push_enviado` null) y los manda a los celulares de esa persona
  con `push_token` (no revocados); después marca `push_enviado`. Un token
  que Google rechaza (UNREGISTERED) se borra. Así no hay que tocar cada
  servicio que crea avisos. La migración `20261019120000_push_firebase`
  marca lo que ya estaba en la campanita para no reenviarlo al estrenar.
  Los textos salen de `textos-aviso.ts`, los mismos que arma la app.
- **App:** `firebase_core` + `firebase_messaging` (aprobadas el
  2026-10-19). Al entrar registra el token (`PUT /celulares/mio/push`); con
  la app abierta muestra el aviso como notificación local (canal `avisos`)
  y refresca la campanita; al tocarlo, abierta o cerrada, abre la `ruta`
  que trae. Al cerrar sesión, la API borra el token de ese celular.

**Consecuencias.** Solo Android (iPhone necesita cuenta de Apple). Sin la
credencial no cambia nada. `firebase_messaging` 17 trae el registro por FID
("direct send"); se usa el token clásico mientras la API HTTP v1 mande por
`token`. Queda para la fase 5 del plan de Anuncios: los textos por tipo de
anuncio (evento, encuesta, fotos, video, lectura obligatoria).

## ADR-078 · Qué se puede publicar, guiado, y el "Texto con fondo" (2026-10-19)

**Contexto.** El usuario pidió un listado de todos los tipos de anuncio que
se pueden subir ("con solo texto y su título, o video, el fondo, la imagen")
y que el editor guíe cada uno; y aceptó el tipo "Texto con fondo" con fondos
de la marca, colores de fondo y de texto personalizables y vista previa (plan
de Anuncios, fase 3, `31_PLAN_ANUNCIOS_RED_SOCIAL.md`).

**Decisión.**
- **Seis tipos, los mismos en la web y en la app:** Texto, Texto con fondo,
  Fotos, Video (enlace de YouTube), Evento y Encuesta. Lectura obligatoria y
  fijar siguen siendo marcas sobre cualquiera. No hay columna `tipo`: el
  tipo se deduce de lo que trae el anuncio (fondo, fotos, enlace, fecha,
  opciones), como hasta ahora.
- **El editor empieza por "¿Qué quieres publicar?":** en la web, una grilla
  de seis tarjetas; en la app, chips arriba de la hoja. Elegido el tipo, el
  formulario muestra solo lo que corresponde (las fotos no van con el texto
  con fondo ni con la encuesta; el evento y la encuesta no van con el texto
  con fondo). Los atajos del composer (Foto, Video, Evento, Encuesta) eligen
  el tipo directo. Al editar, el tipo ya viene elegido.
- **Texto con fondo:** `anuncio.fondo` guarda el nombre de un fondo de la
  marca (`azul`, `mar`, `verde`, `noche`, `morado`, `calido`, en
  `libs/shared/src/anuncios.ts`, los mismos degradados en web y app) o un
  color `#rrggbb` propio; `anuncio.color_texto`, el color del texto. El
  mensaje va hasta 280 letras, sin fotos ni video (la API lo rechaza con
  400); el título es opcional y, si falta, se arma con el principio del
  mensaje. Se ve igual en el muro, el detalle, el tablón del Inicio y la
  vista previa del editor (`<app-texto-fondo>` / `TextoFondo`): centrado,
  grande, y la letra baja con el largo. En la web los colores propios se
  eligen con el selector del navegador; en la app, con muestras.
- Migración `20261019170000_anuncio_fondo`.
- **Ajustes tras la revisión del usuario (la misma tarde):** en el tablón
  del Inicio el texto con fondo llena el marco (antes quedaba como una
  franja) y el solo texto va sobre un fondo suave de la marca con una
  comilla de adorno: corto, centrado y grande; largo, desde arriba y se
  desvanece abajo. El detalle toma la anatomía del de Instagram: con foto o
  video, el diálogo ocupaba casi toda la ventana (94 % del alto; **desde el
  2026-10-24 ya no**: el usuario lo vio en producción, "un gran anuncio, no
  da", y la media mide hasta 620 px de alto o el 72 % de la ventana, con el
  ancho que pide su forma y achicándose con ella si no entra, así una foto
  16:9 no queda flotando en negro; el panel baja a 26rem y necesita 460 px
  de alto; y el p-dialog mide siempre `auto`, porque PrimeNG aplica el ancho
  al abrirse y no lo vuelve a aplicar: con red lenta el diálogo abría a 46rem
  antes de que llegara el anuncio y la foto y el panel quedaban recortados),
  la media va sobre negro a la izquierda con la forma de la foto y
  la columna derecha es la conversación: cabecera con el menú, el
  anuncio como primera entrada (autor, título, texto, evento, encuesta,
  lectura obligatoria), los comentarios como entradas, y abajo las acciones
  (♥ con las reacciones al pasar el mouse, comentar, copiar el enlace,
  guardar), "N reacciones · Visto por X de Y", la fecha y "Agrega un
  comentario… Publicar". La X queda afuera, arriba a la derecha, sobre el
  fondo oscuro (tocar afuera o Escape cierra). Y el **evento puede ir entre
  dos fechas**: `anuncio.evento_hasta` (migración
  `20261019200000_anuncio_evento_hasta`; null = el mismo día; la API rechaza
  un "hasta" anterior al inicio), el editor usa el calendario de Solicitudes
  (web `<app-calendario-rango>`, app `RangeCalendar` con fines de semana y
  días corridos), se muestra "23 – 25 oct" / "Del viernes 23 al domingo 25 de
  octubre", dice "en curso" mientras dura, el filtro Próximos lo incluye
  hasta que termina y la agenda de quienes lo sumaron abarca todos los días.
- **Pulido estético (la misma noche, "revisa bien, a nivel estética"):** en
  el tablón del Inicio la **encuesta va en el mismo marco 16:9** que la foto
  o el texto (fondo suave de la marca, centrada, se vota ahí) y **los marcos
  toman el espacio que sobra** de la tarjeta (en el carrusel todas miden lo
  que la más alta), así ninguna queda con un hueco entre las reacciones y el
  pie, que era la queja. Las opciones de la encuesta dejan de ser píldoras:
  barras redondeadas (12 px) con el círculo a la izquierda, iguales en la
  web y en la app (APK 2.5.7). En el detalle faltaba el espacio entre el
  autor y el título (Angular quita los espacios entre etiquetas: `&ngsp;`) y
  "Fijado" era una pastilla. En "¿Qué quieres publicar?" cada tipo lleva su
  ícono de color, el mismo de los atajos del composer. Y tildes que
  faltaban: "hace N días", "recién", "Todo el día", "Quién lo vio",
  "búsqueda", "Todavía", "Último", "tablón", "Para quién", y "Suelta las
  fotos" (era voseo).

**Consecuencias.** La guía es por tipo, pero lo que ya se publicó no cambia.
Los avisos por tipo ("X publicó un evento…") son la fase 5. Una app vieja
muestra el texto con fondo como texto común (lee `cuerpo`).

## ADR-079 · La barra de arriba con el menú de la cuenta, y "Mi equipo" en la web (2026-10-19)

**Contexto.** El usuario pidió mejorar la barra superior: "ahí donde está la
foto de perfil, que hay que mejorar y centrar; poner perfil y demás
configuraciones; en Configuración poder volver atrás, porque al actualizar
se va al primer menú; que cambiar contraseña sea mejor; y poner Mi equipo".

**Decisión.**

- **La barra:** a la izquierda "Hola, Jhammil" (el primer nombre con
  mayúscula inicial aunque la ficha esté en mayúsculas) y en el Inicio el
  nombre de la empresa; sin la pastilla del rol. A la derecha el Pomodoro
  (si corre), la campana y **el avatar, que abre el menú de la cuenta**,
  "el típico" (el usuario mostró el de Zoho): arriba la foto grande, el
  nombre, el correo, el rol y el enlace "Mi cuenta"; en el medio Mi perfil,
  Mi asistencia, **Mi equipo** (u "Horario de todos" para quien ve toda la
  empresa; solo con `reportes.ver`, `agenda.equipo` o `permisos.aprobar`,
  como la API de `/equipo`), Cambiar mi contraseña y Configuración (con
  `configuracion.gestionar`); abajo los botones **Cambiar de cuenta** y
  **Cerrar sesión**. La llave suelta de la barra desaparece: vive en el menú.
- **Cambiar de cuenta y las cuentas recordadas:** el navegador recuerda
  (localStorage, solo correo y nombre, hasta 4) con qué cuentas se entró. El
  login empieza con "Elige tu cuenta": se toca una y se escribe solo la
  contraseña (la cuenta elegida se muestra en vez del campo de correo, con
  "Cambiar"), cada una se puede quitar con la ×, y "Usar otra cuenta" abre
  el formulario completo. "Cambiar de cuenta" en el menú cierra la sesión y
  lleva ahí.
- **La foto de perfil se encuadra antes de subirla:** al elegirla se abre
  "Encuadrar la foto" con el círculo tal como se ve en la barra y el muro
  (`<app-encuadre-foto [cuadrado]>`, el mismo del tablón); se arrastra para
  centrar la cara y se acerca; se recorta exactamente lo que se ve
  (`recortarConEncuadre`, 512 px) y recién ahí se sube. Antes se recortaba
  al centro sin preguntar.
- **Configuración guarda la pestaña en la URL** (`?tab=feriados`): al
  actualizar sigue en la misma, el botón de volver del navegador recorre
  las que se visitaron y los avisos siguen pudiendo abrir una directo. Los
  pasos del organigrama cambian la señal y un efecto la lleva a la URL.
- **Cambiar mi contraseña:** la actual, la nueva con medidor (Débil /
  Aceptable / Fuerte) y repetida; tres reglas que se marcan mientras
  escribe (8 caracteres, distinta de la actual, las dos coinciden); el
  botón se habilita solo cuando se cumplen; Enter envía; se avisa que se
  cierran las otras sesiones. Mensajes con tildes también en la API y en
  el login.
- **Mi equipo / Horario de todos en la web** (`/mi-equipo`): la misma
  anatomía que en la app (brief 7.13, ADR-073) con los endpoints de
  `/equipo`: En vivo (la barra del día de 06 a 20 con el turno, lo
  trabajado, la llegada y la línea de ahora), Por día (la tira de la semana
  y Entrada · Alm. · Regreso · Salida · Horas de cada persona) y Semana (la
  llegada de cada día, en una tabla; tocar un día lleva a Por día). Buscador
  y filtros con conteo (Todos, Marcaron, Tarde, Sin marcar, Ausentes),
  agrupado por área. Tocar a alguien abre su hoja con "Recordarle marcar"
  (hoy, si no marcó). El estado va como punto de color con texto, sin
  pastillas. En el Inicio, "Estado de mi equipo → Ver todos" lleva al
  Dashboard a quien ve toda la empresa y a Mi equipo a un jefe.

- **El riel izquierdo no repite lo del menú de la cuenta** (pedido la misma
  noche): se fueron Perfil, Configuración y Salir del riel y del panel "Más"
  del celular; viven en el avatar.
- **Mi perfil con la estética del Inicio** (el usuario mostró la ficha de
  Bizneo: "parecido pero mejor, tenemos todo el ancho"): `/mi-perfil` y la
  ficha de RR.HH. usan todo el ancho (`.perfil-v2`, con los tokens de
  inicio-v2.css). La cabecera lleva la foto grande (112 px, con la cámara
  para cambiarla y el encuadre), el nombre con mayúscula inicial, cargo ·
  área · sucursal, "Reporta a", los atajos (Mi asistencia, Agenda,
  Solicitudes, Mi equipo) y a la derecha los datos clave (Activo, ID
  biométrico, cuándo ingresó y la antigüedad, el contrato, el correo).
  Cada sección (Datos personales, Contacto, Datos laborales, Datos
  bancarios, Contactos de emergencia) es una tarjeta que **se lee** (etiqueta
  y valor en cuatro columnas, fechas largas, edad, "Bs 3.500,00") y **se
  edita de a una** con "Editar" → Guardar / Cancelar; la API sigue
  recibiendo la ficha entera. Lo de siempre (candados del ERP, sueldo del
  ERP, finiquito, documentos) sigue igual, abajo. "Marcar desde el celular"
  se proyecta después de la cabecera (`despuesDeCabecera`).
- **Descuentos como un directorio de personas** (el usuario mostró el
  "People Directory" de Bizneo: "con fotos de perfil que cada uno se ponga,
  y un mejor modal, más detallado"): en vez de la tabla, tarjetas en tres
  columnas con la foto, el nombre, cargo · área · sucursal, los días de
  descuento en grande, las líneas del mes (atrasos, inasistencias,
  adelantos, horas extra, para revisar, sin goce, monto para el admin) y el
  estado en el ERP como punto con texto. Buscador por nombre, cargo, área o
  sucursal. Tocar la tarjeta abre **el detalle de la persona**: cabecera con
  foto y estado, cuatro cifras (se descuenta, atrasos, inasistencias, horas
  extra), los avisos (sin marcas, para revisar, boleta que no coincide), día
  por día, anticipos y préstamos (con enlace), horas extra (con "Revisar N
  por aprobar"), días sin goce y qué llegó a la planilla del ERP concepto
  por concepto; desde ahí "Ajustar la sanción". La API de `/descuentos/:mes`
  manda ahora `cargo` y `fotoUrl` de cada persona.
- **Empleados como el mismo directorio** (2026-10-20, "ahora haz lo mismo
  con Empleados"): la tabla con PIN, nombre, sucursal, área, equipo y
  estado se vuelve tarjetas del tamaño de las de Descuentos (tres por
  fila; el usuario probó una versión chica estilo Bizneo y pidió "cards
  más grandes"): la foto, el nombre, el cargo, el área y la sucursal con
  su color, el ID biométrico y el equipo donde marca, el correo
  corporativo como enlace y el estado (los inactivos se ven apagados).
  Arriba, filtros por estado (Activos · Inactivos · Todos, con cuentas),
  por sucursal (solo si hay más de una) y el buscador (nombre, cargo,
  área, sucursal, correo, ID o equipo, sin importar tildes). Lo que viene
  del equipo o de la configuración en mayúsculas y con puntos o guiones
  bajos ("OFICINA_CENTRAL", "Alejandro.Larrea") se muestra como nombre
  ("Oficina Central", "Alejandro Larrea"). `/empleados` manda ahora
  también `emailCorporativo`, y hay `GET /empleados/:id` con la misma
  forma. Reusa las piezas del directorio de Descuentos (`dc-buscar`,
  `dc-grilla`, `dc-card`) más las suyas en `empleados-v2.css`.
- **Tocar la tarjeta abre la página de la persona, no un modal** (el
  usuario: "que al momento de hacer click NO muestre en modal, sino en
  otra página mejor ordenado", y después: "así tenemos más ordenado por
  pestañas… acá sí sería bien el perfil de cada empleado, a nivel de
  RR.HH.", con la página de empleado del ERP como referencia: "algo como
  esto pero con lo nuestro"). Es `/empleados/:id` (`EmpleadoPagina`), con
  rutas hijas por pestaña; las hijas leen el `:id` del padre
  (`paramsInheritanceStrategy: 'always'` en el router). Las URLs viejas
  `/empleados/:id/ficha` y `/empleados/:id/kardex` siguen valiendo.
  - **La cabecera, como la del ERP:** la foto (96 px, con "Cambiar foto" y
    el encuadre para quien gestiona fichas), el nombre, una línea en
    texto con puntos (sin pastillas): estado · CI · ID biométrico · ERP
    (el `HR-EMP-…` con la integración) · "Datos por completar" si falta
    CI, nacimiento, ingreso, cargo o teléfono; cargo · área · sucursal ·
    "Reporta a"; cuatro columnas Ingreso (con "4 años, 9 meses, 7 días"),
    Teléfono, Correo y Vacación (el saldo con duodécimas); a la derecha el
    anillo del expediente ("35 % · 7 de 20 requisitos recibidos", de
    `/empleados/:id/requisitos`, que con el ERP se lee del kardex de allá)
    y los accesos "Kardex" e "Kardex de vacaciones" (el que se imprime y
    firma). Debajo, las pestañas.
  - **Resumen** (`ResumenPersona`, la primera): "Datos personales y
    laborales" de un vistazo (nacimiento y edad, ingreso y antigüedad,
    cargo, contrato, área, sucursal, a quién reporta, quién le aprueba,
    CI, teléfono, dirección, correos, banco y cuenta salvo que vivan solo
    en el ERP, el equipo donde marca; "se cambian en la pestaña Ficha; lo
    que manda el ERP se cambia allá"), **"Para completar el expediente"**
    (foto, datos personales que faltan, contacto, contacto de emergencia,
    datos laborales, bancarios, requisitos documentales pendientes, sin
    horario propio; cada uno con "Completar" a su pestaña) y
    **Observaciones** (las del empleado del equipo biométrico, que ya
    existían: `PATCH /empleados/:id` con solo `observaciones`).
  - **Ficha** (`FichaEmpleadoRrhh`): la ficha de RR.HH. de siempre sin su
    cabecera (`sinCabecera`, la pone la página): marcas del celular y las
    secciones personales, contacto, laborales, bancarios, emergencia,
    documentos, sueldo del ERP, finiquito. **La fecha de ingreso se
    corrige aquí**, en Datos laborales.
  - **Vacaciones** (`VacacionesPersona`, con `vacaciones.gestionar`),
    como su kardex (el usuario: "cada ficha de empleado que se vea con
    más detalles, es como su kardex, y poder añadir sus vacaciones en
    lugar de hacerlo en Solicitudes, que eso es más para empleados"):
    saldo hoy con duodécimas, lo que puede pedir ya, lo gozado y la
    gestión en curso, las alertas, el ingreso, la antigüedad, las
    gestiones cumplidas y cuántas vacaciones con fechas; la tabla
    **gestión por gestión** y el **detalle de vacaciones** (cada una con
    sus fechas, reincorporación, días hábiles y documento; lo sin fecha
    también, con "Deshacer"). Arriba: **"Registrar vacación"** (con
    `permisos.gestionar`; el usuario probó un diálogo corto y pidió que
    "debe hacerse como planteamos en la parte de Solicitudes, con todos
    los requerimientos que quedamos": abre el flujo completo de
    "Registrar vacación" de Nueva solicitud,
    `/permisos/nuevo?tipo=vacacion&empleadoId=…&registro=1&volver=/empleados/:id/vacaciones`,
    con la persona ya elegida, el calendario, la previa con el saldo, el
    documento y el resumen de alta directa; al registrar o cancelar vuelve
    aquí por `?volver=`, que Nueva solicitud acepta solo para rutas
    internas), **"Registrar sin fechas"** (el mismo diálogo del detalle de
    vacaciones, ahora el componente compartido `app-ajuste-vacacion`) y
    **"Kardex para firmar"**.
  - **Descuentos** (`DescuentosPersona`, con `descuentos.gestionar`; el
    usuario: "los descuentos de cada uno viendo los registros por atraso
    o para un ajuste más detallado"): el mes de la persona (mes anterior
    y siguiente), las cuatro cifras (se descuenta, atrasos,
    inasistencias, horas extra; el admin ve el monto), los avisos (sin
    marcas, para revisar, boleta que no coincide), **día por día** (fecha,
    qué pasó, minutos tarde), anticipos y préstamos (con enlace), horas
    extra (con "Revisar N por aprobar" hacia Descuentos), días sin goce y
    qué llegó a la planilla del ERP; **"Ajustar la sanción"** ahí mismo.
    El diálogo del ajuste es ahora uno solo (`app-ajuste-sancion`, el
    usuario: "arregla el modal"), en Descuentos y en esta pestaña: lo
    calculado y lo que queda concepto por concepto (atrasos e
    inasistencias, con los minutos y las faltas que lo explican), la
    diferencia respecto de lo calculado, el total antes y después (con el
    monto y el valor del día para quien ve sueldos), la lista de los días
    con sanción o para revisar, el ajuste vigente y el motivo; "Guardar el
    ajuste" solo con motivo y si algo cambia, "Volver a lo calculado"
    solo cuando hay ajuste (el mismo `PUT /descuentos/:mes/:empleadoId`).
    Los tipos y textos de Descuentos pasaron a `descuentos-modelo.ts`
    para compartirlos.
  - **Kardex** (ADR-054, `kardex.ver`): la misma página, sin "Volver" ni
    "Ver ficha" (sobran dentro de la pestaña), con "Imprimir".
  - **Horario** (`HorarioPersona`, con `empleados.gestionar`): las
    asignaciones de horario semanal o patrón rotativo con vigencia, y
    "Asignar horario" (el diálogo de siempre, F3).
  - **Equipo biométrico** (`EquipoPersona`): el nombre como lo manda el
    equipo, el equipo habitual con su serie, el área asignada, el estado y
    las observaciones; "Editar" ahí mismo (lo que era el modal "Editar
    empleado" de la tabla). Al guardar, la cabecera se vuelve a leer.
  - **Margen:** el usuario vio la ficha pegada a los bordes en pantallas
    anchas ("la ficha del empleado es el margen"): `.perfil-v2` tiene
    ahora un ancho tope de 1560 px centrado y 32 px a los lados (Mi perfil
    también).
  - **Con la integración (8083):** verificado el 2026-10-20. La cabecera
    muestra el `HR-EMP-…` y el correo que manda el ERP, el Resumen no
    pide datos bancarios (viven solo en el ERP, ADR-055) y dice que lo
    del ERP se cambia allá, el anillo cuenta los requisitos del kardex
    del ERP, Descuentos muestra montos, horas extra y lo que llegó a la
    boleta.

- **La app, como la web (2026-10-20, APK v2.5.8):** el usuario mostró la
  encuesta en el celular con el texto de cada opción pegado arriba y un
  hueco abajo (el `Stack` de la opción no estiraba la fila: `StackFit.expand`)
  y pidió que "los textos normales, y con fondo de color, deberían estar
  como en web o más o menos". En el tablón del Inicio de la app, un anuncio
  de solo texto va ahora en el mismo marco que la web (`MarcoTexto`: el
  marco de las fotos con el fondo suave de la marca y la comilla grande;
  corto centrado y grande, largo desde arriba y desvanecido abajo, con el
  mismo `partesTexto`), y el texto con fondo llena ese marco (508 / 290).
- **El muro de la app con aire (APK v2.5.9):** el usuario mostró un muro
  de Instagram ("no quiero algo así, pero inspirado con lo nuestro, como
  lo íbamos planteando"): cada publicación es ahora una tarjeta con 12 px
  de aire alrededor, la cabecera arriba (foto, el nombre como nombre,
  "Nuevo", para quién), el título y el texto sin la sangría de Hilos, las
  fotos (4:3) y el texto con fondo (16:9) de borde a borde de la tarjeta,
  los bloques (lectura obligatoria, encuesta, evento) con su margen, las
  acciones ♥ 💬 ➤ 🔖 con el número al lado del ícono, "N reacciones · N
  respuestas" en palabras, la última respuesta como pie y "hace 23 h" al
  final. La línea que unía el avatar con la respuesta (Hilos) se fue.
- **Las fotos enteras y con zoom (APK v2.5.10):** el usuario mostró una
  captura ancha recortada al 4:3 ("no se ve bien, con las fotos más; si
  son pequeñas no las puedo ver"). En el muro, una foto sola va entera
  con el alto que le toca por su proporción (`FotoEntera`, tope de 480
  px, nada se recorta); con varias, el carrusel 4:3 muestra cada una
  entera sobre fondo suave. Tocar una foto (en el muro o en el tablón
  del Inicio) abre el **visor a pantalla completa** (`VisorFotos`): la
  foto original (`/anuncios/fotos/:id` sin `tam=vista`,
  `rutaFotoOriginal`), con pellizco para acercar y deslizando entre
  fotos; el doble toque sigue siendo "me gusta". Queda medido como
  `anuncio.fotos` (ADR-072).
- **"Para quién" como barra desplegable (APK v2.5.11):** en Publicar de la
  app, las pastillas de toda la empresa y las áreas se vuelven una barra
  como el selector de tipo de Solicitudes (el usuario: "en barra
  desplegable, como el de Solicitudes, con algún ícono al lado"): el
  ícono (el mundo para toda la empresa, la gente con el color del área),
  el destino, qué significa ("Lo ven todos" / "Solo quienes están en el
  área") y la flecha; tocarla abre la lista en una hoja con cada destino
  y una marca en el elegido (`_SelectorDestino`).
- **El logo de la marca en la app (APK v2.5.12):** el usuario pasó el logo
  oficial (`img.gemmatex.com/uploads/LOGOS/logo2.png`: el emblema GX con
  GEMMATEX debajo, fondo transparente). De ahí salen el **ícono de
  Android** (adaptativo: el emblema sobre blanco en `mipmap-anydpi-v26`,
  con el clásico para Android viejo; antes era el de Flutter), la
  **pantalla de arranque** (el emblema centrado sobre blanco) y el **logo
  grande del login y la bienvenida** (`assets/img/logo_gx.png`). La barra
  de arriba conserva el logo horizontal con el eslogan. El ícono de la
  web ya era el emblema.
- **El lápiz de la esquina (datos rápidos):** el usuario pidió "una opción
  rápida en la esquina superior derecha para editar datos rápidos, como
  inactividad y sucursal". En la cabecera de la página de la persona, un
  botón redondo con el lápiz (con `empleados.gestionar`) abre "Datos
  rápidos": estado (activo / inactivo), sucursal y área, y guarda con
  `PATCH /empleados/:id`, que ahora acepta también `sucursalId`
  (validado como de la empresa). La pestaña Equipo biométrico suma la
  sucursal a su edición.
- **Biométricos en Configuración** (el usuario: "Biométricos debería ir
  en ajustes"): el riel pierde "Biométricos"; los equipos viven en
  Configuración → Biométricos (pestaña `biometricos`, con
  `equipos.gestionar`, después de Sucursales). `/equipos` redirige a
  `/configuracion?tab=biometricos`.
- **Cuatro por fila:** Empleados y Descuentos muestran cuatro tarjetas
  por fila (tres hasta 1400 px, dos hasta 1000, una en el celular).
- **Producción:** el usuario corrió `deploy.sh` el 2026-10-20 a las 15:08;
  quedó en 1362663 con las 47 migraciones y la API reiniciada. El
  anuncio 19 ("prueba cel") se había publicado antes contra la API
  vieja, que descartó el fondo: quedó sin color y hay que publicarlo de
  nuevo; los que siguen ya lo guardan.

**Consecuencias.** El rol ya no se ve en la barra (está en el menú). Un
jefe tiene por fin en la web lo que tenía en la app para su gente. Las
cuatro pantallas (perfil, Mi equipo, Descuentos, Empleados) comparten los
tokens v2, y la página de cada persona (con pestañas) es el perfil de RR.HH. Queda para después: Mi equipo en el panel "Más" del celular, las
preferencias de la app (tema, letra) sin equivalente web, y una vista de
lista (tabla) opcional en Descuentos y Empleados si RR.HH. la extraña.

---

## ADR-080 · Horas extra solo después de la salida, con el jefe antes de RR.HH., sin redondeo, y las dos actas de RR.HH. generadas por la app (2026-10-20)

**Contexto.** RR.HH. arma a mano dos actas en Word por persona: el
"Acta - Informe para el pago de horas extras" de un mes y el "Acta de
regularización y actualización de kardex histórico individual de
vacaciones". El usuario las pasó ("tengo 2 kardex que se deberían
generar automáticamente… quisiera que se mantuviera el mismo formato") y
pidió tres cambios de regla: "para las horas extra solo tienen que valer
después de las 6:30, no los de la mañana o mediodía", "previa
autorización de su jefe de área", y "en los kardex se redondea la hora
por temas monetarios; sería bueno que no se redondee". Preguntado
(AskUserQuestion), eligió que **la persona pide y el jefe aprueba antes
que RR.HH.** (no días autorizados por adelantado) y **los dos formatos,
PDF y Word**.

**Decisión.**
- **Solo después de la salida.** El motor calcula además
  `extrasSalidaHoras` (`libs/domain/motor/jornada.ts`): en día laborable,
  lo que la marca de salida real pasa de la salida esperada del horario;
  llegar temprano o acortar el almuerzo no cuenta. En día no laborable,
  todo lo trabajado. La regla `soloDespuesSalida` (prendida de fábrica,
  Configuración → Horas extra) decide si se pide eso o todo lo que pase
  de la jornada, como antes.
- **El jefe de área autoriza antes de RR.HH.** Estado nuevo
  `aprobada_jefe` (migración `20261020210000_hora_extra_jefe`, con quién
  y cuándo). Flujo: la persona pide → el jefe de área (el aprobador del
  organigrama, o alguien de más arriba en su cadena) autoriza o rechaza
  (`POST /horas-extra/:id/aprobar-jefe` y `rechazar-jefe`, su bandeja en
  `GET /horas-extra/bandeja-jefe`) → RR.HH. aprueba (puede bajar las
  horas) o rechaza. Sin jefe en la cadena, o con la regla
  `aprobacionJefe` apagada, va directo a RR.HH.; RR.HH. no puede saltarse
  al jefe cuando hay uno ("Falta la autorización del jefe de área"). La
  bandeja de RR.HH. pide `estado=pendiente` y muestra "Esperando al jefe
  de área" sin botón de aprobar. Web: Solicitudes → Por aprobar tiene las
  filas del jefe ("Autorizar"); el camino es Pedido → Jefe → RR.HH. →
  Planilla; aviso `hora_extra_autorizada` al que pidió. La app muestra el
  estado y lo cancela; la aprobación sigue siendo de la web.
- **Sin redondeo y domingo al triple, de fábrica:** `redondeoMin: 0`
  (minuto a minuto) y `recargoDescanso: 200` (valor hora × 3, como el
  acta). Las empresas con reglas guardadas conservan las suyas: en dev se
  cambiaron; en producción hay que ponerlas en Configuración → Horas
  extra.
- **Las dos actas, generadas por la app** (módulo `apps/api/src/actas`):
  `GET /actas/horas-extra/:empleadoId?desde=YYYY-MM&hasta=YYYY-MM` (con
  `permisos.gestionar`) y `GET /actas/vacaciones/:empleadoId` (con
  `vacaciones.gestionar`) devuelven el acta como datos; con
  `formato=docx`, el Word. El Word se arma a mano en OOXML con **jszip**
  (ya venía con exceljs; ahora dependencia directa de la API): Courier
  New, hoja oficio, márgenes 2,5 × 3 cm, las mismas secciones y textos.
  La web tiene las páginas `/empleados/:id/actas/horas-extra` y
  `/empleados/:id/actas/vacaciones` con el mismo contenido para imprimir
  o guardar como PDF, y el botón Word; se llega desde la página de la
  persona (Vacaciones → "Acta de kardex", Descuentos → "Acta del mes",
  la cabecera → "Acta de vacaciones").
  - *Horas extra:* solo las aprobadas del período; por día, el día de la
    semana y la fecha, el horario regular (los bloques del turno), el
    horario trabajado (de la salida del horario a la marca real de
    salida; en domingo, de la primera a la última marca), las horas en
    horas y minutos **sin redondear**, el motivo y el documento; totales
    de días laborables y de domingos/libres/feriados por separado; valor
    hora = haber básico ÷ días ÷ horas (reglas), hora extra al factor
    laborable y la de domingo al factor de descanso, montos con los
    minutos exactos y la sumatoria; la cuenta bancaria de la ficha; la
    declaración y las firmas (el trabajador y quien tiene el cargo
    "Gerente General" en el organigrama). El haber básico sale del ERP o
    de la ficha; si no está, queda en blanco para llenar.
  - *Vacaciones:* código `RRHH-KV-<id>`, los datos del colaborador (CI,
    cargo, área, sucursal como ciudad, ingreso, antigüedad, contrato,
    estado), antecedentes, la tabla gestión por gestión con la
    antigüedad al cierre de cada gestión, los totales, el detalle de cada
    vacación (y lo registrado sin fecha) con su documento, el saldo con
    duodécimas, los documentos de respaldo y la conformidad.

**Consecuencias.** Lo pedido con las reglas viejas (horas de la mañana,
redondeadas) sigue valiendo como se aprobó; el acta lo muestra con el
tramo "hasta donde alcanzan las horas". Las actas reemplazan al "Kardex
para firmar" como salida de RR.HH. (la página vieja sigue existiendo).
Pendiente: el número correlativo del acta de vacaciones (hoy es el id de
la persona), el tipo de cuenta bancaria (siempre "Caja de ahorros") y la
ciudad de la sucursal como dato propio en vez de deducirla del nombre.

## ADR-081 · La ficha de asistencia en pantalla muestra el desempeño; la de siempre se imprime con membrete y firmas (2026-10-21)

**Contexto.** En Reportes, al entrar a una persona se veía la ficha de
V1: una tabla de marcas con fondo tipo formulario, pensada para
imprimirse. Servía para el papel, pero no para leer de un vistazo cómo
le fue a la persona en el mes (puntualidad, horas, dónde marcó). Y las
marcas del celular quedaban escondidas: un número junto a la hora, sin
la foto, que es justamente lo que RR.HH. quiere ver cuando revisa un día.
El usuario pidió dos cosas: que la ficha actual sea la versión para
imprimir (en oficio y con firmas) y una ficha nueva en pantalla con más
información del desempeño, como el timesheet de Bizneo; y que la marca
del celular con su foto se vea "específicamente en el día, o con un
click y un modal".

**Decisión.**

- **La ficha en pantalla** (`reportes/empleado/:id`, componente
  `app-ficha-asistencia`) se arma con los mismos datos de `GET /reportes`
  (el motor no cambia): a la izquierda la persona (foto, área, sucursal,
  enlace a su página), *Días con observaciones* (llegó tarde, salió
  temprano, horas de más después de la salida, sin marcas, para revisar),
  *Ausencias* (permisos por tipo, feriados, días libres), *Dónde marcó*
  (biométrico vs. celular, y cuántas del celular faltan revisar) y las
  Observaciones editables. Arriba el mes con flechas (la URL recuerda el
  período) y cuatro cifras: puntualidad (días a tiempo sobre días
  marcados), horas trabajadas sobre las esperadas, balance y atraso
  acumulado. Abajo el día por día: número y día de la semana, turno,
  entrada y salida del horario (sin horario, la primera y la última
  marca), horas, balance y los íconos del día (atraso, salió antes, para
  revisar, celular, horas de más). Los días libres, feriados y permisos
  van en gris con su nombre; los días sin marcas en rojo "Sin marcas".
  Nada de pastillas ni colores de fondo fuertes.
- **El día** se abre con un clic: las cuatro marcas del horario con lo
  esperado, lo marcado y la diferencia en minutos; las otras marcas del
  día; y **las marcas desde el celular con su foto** (miniatura, hora,
  estado, celular, precisión y "Ver en el mapa"). Tocar la foto abre el
  diálogo de siempre de la marca desde afuera (`app-marca-fuera-dialog`),
  con la foto grande y la de perfil, para revisarla. "Editar marcas"
  abre el editor que ya existía.
- **La hoja para imprimir** (`reportes/empleado/:id/imprimir`) es la ficha
  de V1 tal cual, con membrete (logo, razón social, departamento, título
  "Ficha de asistencia y puntualidad", fecha de impresión y período) y
  tres firmas: trabajador, jefe de área y Recursos Humanos. Se imprime en
  oficio (`@page` global, 216 × 330 mm). "Imprimir / PDF" en la ficha en
  pantalla lleva a esta hoja.
- `horasEsperadas` y `extrasSalidaHoras`, que la API ya mandaba por día,
  entran al DTO de la web: el balance del día es trabajadas menos
  esperadas, y las "horas de más" son solo las de después de la salida
  (ADR-080).

**Consecuencias.** La pantalla de Reportes por persona cambia de cara;
la tabla vieja sigue existiendo solo para el papel. La puntualidad se
calcula en la web con lo que manda el motor (un día cuenta como "a
tiempo" cuando `retrasoMin` es 0); si algún día se quiere la cifra en el
Inicio o en el ERP, habrá que moverla al motor. Las fotos del celular se
piden una por una (`GET /marcas-fuera/:id`) al abrir el día, nunca al
cargar el mes.

**Addendum (2026-10-21, misma tarde).** El usuario pidió usar toda la
pantalla, las cuatro marcas en la tabla ("entrada almuerzo y salida
almuerzo, como nosotros tenemos") y "datos buenos, capaz una gráfica",
con análisis que sirvan. La ficha en pantalla quedó a todo el ancho
(`pantallaCompleta` en el shell): una cabecera con la persona y el mes;
seis cifras (puntualidad, horas trabajadas sobre esperadas con barra,
balance, atraso acumulado, minutos perdidos con enlace a Descuentos, y a
qué hora llega y sale respecto a su horario de siempre), cada una
comparada con el mes anterior cuando los dos meses tienen al menos tres
días marcados (la web pide el mes anterior aparte); dos gráficas con el
chart.js que ya usa el Dashboard: "Horas por día" (barras contra la
línea punteada de lo esperado; en naranja los días para revisar) y "A
qué hora llega y sale" (puntos de minutos respecto al horario, entrada
llena y salida hueca, rojo cuando el motor contó atraso o salida
temprana); la tabla con Entrada, Salida almuerzo, Entrada almuerzo y
Salida (en rojo la marca que se desvió, en azul la del celular), horas,
balance y la **jornada en miniatura** (la banda del horario y encima lo
trabajado, con una raya por marca); y al lado "Lo que se ve este mes":
frases armadas con reglas (días seguidos sin marcas, días para revisar,
vuelve tarde del almuerzo, el día flojo de la semana, a qué hora llega
y sale, racha a tiempo, contra el mes anterior, marcas del celular),
"Días con observaciones" (también el almuerzo), "Por día de la semana"
(días, a tiempo, tarde, sin marcas, hora de llegada), ausencias, dónde
marcó y observaciones. El horario "de siempre" es el más repetido del
mes, no el promedio, para que los sábados cortos no lo corran.

**Addendum 2 (2026-10-21, noche).** Al verla, el usuario la encontró
"llenísima" y pidió volver a lo limpio del timesheet de Bizneo, sin
gráficas, con el tiempo de atraso y con el análisis abajo "tipo informe
rápido"; y un apartado para cambiar a vacaciones, como el calendario de
ausencias de Bizneo. Quedó así: a la izquierda la persona, "Días con
observaciones", "Ausencias", "Dónde marcó" y las observaciones; a la
derecha el apartado (Asistencia | Vacaciones), el mes con flechas, la
tira de cifras en un solo marco (puntualidad, trabajadas, esperadas y
atraso), el período en una línea con "Imprimir / PDF", la tabla con las
cuatro marcas, horas, balance y **atraso en minutos**, y debajo el
"Informe rápido" con las frases por reglas. Las gráficas y la jornada
en miniatura se quitaron. El apartado **Vacaciones** muestra, con los
datos que ya teníamos (`GET /vacaciones/:id`, el reporte del año y el
historial de solicitudes), la tira con días disponibles (saldo con
duodécimas), los de la gestión en curso, los tomados y las solicitudes
pendientes; el calendario del año con cada día pintado por tipo de
ausencia (vacación, a cuenta, con goce, sin goce, licencia, otro,
feriado); la lista de ausencias del año por tramos; y, para quien
gestiona vacaciones, "Kardex" y "Registrar vacación" (el flujo de
Solicitudes con `registro=1` y vuelta a esta pantalla). El apartado
queda en la URL (`?vista=vacaciones`).

**Addendum 3 (2026-10-21, noche): Mi perfil con el mismo estilo.** El
usuario pidió "este mismo estilo en mi perfil, o perfil para cada
trabajador". `app-ficha-asistencia` ganó un modo `propio` y un apartado
"Datos" que se proyecta desde afuera, y **Mi perfil** (`/mi-perfil`) se
arma con él: a la izquierda quién soy (foto, cargo, área · sucursal · ID,
a quién reporto) y los resúmenes; a la derecha los apartados Datos
(la ficha de siempre con "Editar" y el bloque de marcar desde el
celular), Asistencia (el mes, la tira, las cuatro marcas, el atraso y el
informe rápido) y Vacaciones (el calendario del año, "Mis solicitudes" y
"Solicitar vacación"). Lo propio respeta ADR-076: sin
`asistencia.historial` la flecha al mes anterior se apaga y no hay
comparación con el mes pasado; sin `vacaciones.saldo` la tira muestra la
gestión en curso, los tomados y los pendientes, sin números del saldo.
Como la asistencia pasada está cerrada, el calendario propio pinta las
ausencias del año con las solicitudes aprobadas (`GET /permisos/mios`,
sin domingos) y los feriados solo desde el mes visible; los domingos de
los meses cerrados se muestran como libres. No se ven observaciones de
RR.HH. ni "Imprimir / PDF" ni "Editar marcas". La página vieja
"Mi asistencia" (`/mi-asistencia`, ADR-040) sigue existiendo tal cual.

**Addendum 4 (2026-10-21, noche): el perfil con la propuesta A.** La
primera versión de Mi perfil con este estilo no gustó ("tampoco tanto,
no se ve bien"): en una pantalla ancha todo se estiraba y el apartado
Datos quedaba descolgado. Se presentaron tres propuestas en un lienzo
(A columna fija como Bizneo, B cabecera y pestañas como Empleados, C la
ficha en la columna izquierda) y el usuario eligió **A**. Quedó así, en
Mi perfil y en la página de cada empleado de RR.HH.: todo centrado hasta
1400 px; a la izquierda la persona (foto con "Cambiar foto", nombre,
cargo, área · sucursal · ID, a quién reporta), "De un vistazo" (estado,
carnet, ERP, ingreso, antigüedad, teléfono, correo, vacación, expediente
con su barra, y "Falta: …" cuando hay datos por completar; con el lápiz
de los datos rápidos para quien gestiona) y "Accesos" (Agenda y
Solicitudes para uno mismo; Kardex y las dos actas para RR.HH.); a la
derecha el selector de apartados (Datos | Asistencia | Vacaciones en Mi
perfil; Resumen, Ficha, Vacaciones, Descuentos, Kardex, Horario y Equipo
en la página de RR.HH., ahora como el mismo selector en vez de la
cabecera ancha con pestañas). El apartado Datos y la pestaña Ficha
muestran la ficha de siempre pero compacta: las secciones en dos
columnas y cada dato como una fila "dato · valor"; al editar vuelve la
cuadrícula de campos. El bloque del celular va al final. La cabecera
estilo ERP de la página de la persona (ADR-079) se retira.

**Addendum 5 (2026-10-21, noche): toda la pantalla.** "Recuerda que
tenemos espacio, usa todo el espacio de la pantalla": se quitó el tope de
1400 px. Para que el ancho no se note como estiramiento, el contenido se
reparte cuando hay sitio: la columna izquierda pasa a 310 px desde 1600
px; en Asistencia el informe rápido va al lado de la tabla (400 px, fijo
al hacer scroll) desde 1650 px; los datos de la ficha van en tantas
columnas como quepan de 400 px (tres en su pantalla); el calendario del
año pone tantos meses por fila como quepan de 300 px (cuatro).

**Ajuste (2026-10-23).** "Imprimir por área" (`/reportes/imprimir`) apilaba las
fichas sin membrete ni firmas. Ahora cada persona sale como su hoja propia:
oficio, membrete de RR.HH. con la fecha de impresión y el período, la ficha, y
las firmas del trabajador (con su nombre), del jefe de área (con el nombre del
área) y de Recursos Humanos. "Como en todas las fichas", pidió el usuario.

## ADR-082 · El sueldo y el finiquito son del admin: la persona no ve los suyos (2026-10-21)

**Contexto.** ADR-055 dejaba que cada persona viera su "Sueldo y aportes"
del ERP en Mi perfil, y ADR-058 ponía un interruptor para que el admin
decidiera si cada persona veía su "Finiquito estimado". Al revisar Mi
perfil de un trabajador el usuario fue claro: "No está bien que aparezca
Sueldos y aportes, Finiquito estimado, porque son datos de admin y
RR.HH.".

**Decisión.** Las dos secciones se ven solo con `sueldos.ver` (hoy, solo
el admin: el permiso es fijo y no se delega), también cuando el admin mira
su propio perfil. La API acompaña: `GET /mi-ficha/sueldo` y
`GET /mi-ficha/finiquito` responden 403 sin ese permiso. El interruptor
"que cada persona vea el suyo" desaparece, con sus rutas
`GET/PUT /config/finiquito`; la fila `ajuste` con clave `finiquito` que
pueda existir queda sin efecto. El finiquito sigue en el kardex de cada
persona para el admin.

**Consecuencias.** ADR-055 y ADR-058 quedan corregidos en esto. Si RR.HH.
(sin ser admin) tuviera que ver sueldos, habría que cambiar el permiso
`sueldos.ver` de "solo admin" a delegable: es otra decisión.

## ADR-083 · La app del celular se instala por APK desde nuestra web, con la guía de las pantallas de seguridad (2026-10-21)

**Contexto.** La app Android se repartía como archivo APK por mensaje. Al instalarla,
Android muestra "no puede instalar aplicaciones desconocidas de esta fuente" y Play
Protect pregunta "¿Instalar app desconocida?"; cada persona tropezaba con esas
pantallas sin saber qué tocar. Se evaluaron Firebase App Distribution (gratis, pero
las pantallas siguen), Google Play con cuenta de organización (USD 25, pruebas
internas y después producción, sin pantallas) y, para el iPhone, TestFlight o App
Store no listado (USD 99/año). El usuario decidió seguir con el APK por ahora.

**Decisión.**
- Una página pública en la web, `/app`, con el botón de descarga, la versión
  (`/descargas/app.json`), el código QR del enlace y los pasos con el texto exacto
  de cada pantalla de seguridad; se imprime como afiche. Enlace desde Mi perfil.
- Caddy sirve `/descargas/*` desde el volumen `/srv/descargas` (carpeta fuera del
  repo, `DESCARGAS_DIR`, por defecto `../../descargas`): el APK no entra en la imagen
  ni en git, y publicar una versión es copiar dos archivos (docs/32).
- El nombre del APK no cambia (`gemmatex-asistencia.apk`) para que el enlace y el
  QR sirvan siempre; la versión se lee de `app.json`.

**Consecuencias.** Las pantallas de seguridad siguen (son de Android, no de la
app), pero cada persona sabe qué tocar y por qué. Cuando se quiera quitarlas, el
camino es Play Console (organización, pruebas internas → producción con inicio de
sesión) y, para el iPhone, el Apple Developer Program; Firebase App Distribution
queda solo para probar versiones antes de publicarlas. Google anunció desarrollador
verificado también fuera de la tienda (2026 en algunos países, 2027 en el resto):
la cuenta de Play será necesaria igual.

**Actualización 2026-10-22.** La página `/app` ya no es pública: va dentro del
shell, con sesión, y se llega desde el menú de la cuenta ("App del celular") o
desde Mi perfil → Accesos. El enlace del QR sigue siendo el mismo: sin sesión la
web pide entrar y después vuelve a `/app` (el guard guarda `returnUrl`, solo
rutas propias). Al final de la guía va un video (1080×1920, ~1:40) con los cinco
pasos, hecho como el comercial: pantallas de Android recreadas, la página real y
la app real; vive en `descargas/` junto al APK y `app.json` lo nombra.


## ADR-084 · Términos de uso y aviso de privacidad: se aceptan una sola vez, con "Antes de empezar" en la web y la lectura obligatoria en la app (2026-10-22)

**Contexto.** La app pide ubicación, cámara, huella y notificaciones, y a la
gente nadie le explicaba para qué ni qué no hacemos con su celular. El usuario
pidió un tercer video que lo explique (distinto del comercial y del tutorial de
instalación), que nadie use el sistema sin haber leído y aceptado los términos
y condiciones, que ese paso quede claro con un modal, y que se les diga que
pongan una foto de perfil profesional. Después precisó: "una sola vez", en la
web y en la app; el texto lo revisan RR.HH. y los administradores; un apartado
en el perfil de cada persona; el diálogo "con nuestro estilo" y ancho, "tenemos
un gran campo para esto"; en el celular "no pongas eso [la pantalla
explicativa], solo que nos aseguremos que se lea y se acepten".

**Decisión.**
- **Un solo texto, en la API.** `apps/api/src/terminos/terminos.texto.ts`
  tiene el texto por secciones (`TerminosTexto` en `@asistencia/shared`) y su
  `version`, que es la fecha del texto. `GET /terminos` lo sirve con la
  aceptación de quien pregunta; la web y la app lo dibujan cada una a su
  manera. Cambiar el texto es editar ese archivo y subir la versión: a todos
  les vuelve a aparecer.
- **Una aceptación por persona y versión**, tabla `terminos_aceptacion`
  (usuario, versión, cuándo, desde dónde, IP). `POST /terminos/aceptar` lleva
  la versión que se mostró: si ya cambió, 403 y se vuelve a leer. Queda en la
  auditoría como `terminos.aceptar`. Se acepta una sola vez: en la web o en la
  app, da igual. `/auth/me` y el login traen `terminosPendientes`.
- **Web: el diálogo "Antes de empezar"** (en el shell, `app-terminos-dialogo`),
  el mismo `p-dialog` de siempre, sin X, ancho (76rem) y con el indicador de
  los pasos a todo el ancho. Paso 1: qué hace la app con tus datos y qué no
  (seis puntos) y el video, si `descargas/app.json` lo nombra (`videoDatos`,
  `posterDatos`). Paso 2: el texto completo en un recuadro; "Acepto y
  continuar" se enciende solo al llegar al final y marcar la casilla. Paso 3,
  si la cuenta tiene empleado: la foto de perfil, con un ejemplo de foto
  correcta y uno de incorrecta, "Subir mi foto" (el mismo encuadre de Mi
  perfil) o "Después, desde Mi perfil".
- **App: solo leer y aceptar.** La pantalla `/terminos` antes de todo (el
  router la exige mientras `terminosPendientes`), con la misma regla del final
  y la casilla; nada de pantalla explicativa ni hojas previas a los permisos.
  Desde Configuración → Acerca de → Términos y privacidad se relee.
- **El apartado "Términos y privacidad"** en la columna izquierda de Mi perfil
  y de la página de la persona (`app-terminos-card`): aceptados cuándo, desde
  dónde y qué versión, o "Todavía no los acepta"; "Leer los términos" y "Ver el
  video". En la página de la persona solo con `fichas.gestionar`
  (`GET /terminos/persona/:empleadoId`).
- **El texto es un borrador** hasta que RR.HH. y los administradores devuelvan
  revisado el de `~/Documents/APP-ASISTENCIA/terminos/`; lo marcado [REVISAR]
  quedó en lenguaje neutro. El video "Antes de empezar" (persona de ejemplo:
  Janneth Canaviri, ficticia) se hace aparte; mientras no exista, el paso 1 va
  sin video.

**Consecuencias.** Al desplegar, a todas las cuentas les aparece una vez, en
la web o en la app, lo que abran primero. Una cuenta sin empleado ve dos
pasos. Si se cambia el texto sin subir la versión, nadie lo vuelve a aceptar.
Guía: docs/33; la API para la app: docs/30 §17.

## ADR-085 · Los días de una solicitud se cuentan en días hábiles en todos lados, y el jefe ve el detalle antes de aprobar en la app (2026-10-23)

**Contexto.** Gemmatex trabaja de lunes a sábado: todos los horarios tienen
turno el sábado y el domingo libre. La API ya contaba así las vacaciones (los
días del horario de cada persona, sin feriados, ADR-060), pero solo las
vacaciones: a los permisos les devolvía `diasHabiles: null`, la web mostraba el
total en días corridos y pintaba el sábado como fin de semana, y la app contaba
de lunes a viernes. Un permiso "de martes a martes" salía con 8 días en la web
y 5 en la app, cuando son 7 (o 6 si hay feriado). El usuario pidió que "el
rango de fechas desde martes a martes no debe contar el domingo", también en
la app. Además, en la app, quien aprueba (jefe, RR.HH., admin) solo veía
nombre, fechas y motivo con los dos botones: "no puede ver el detalle del
permiso".

**Decisión.**
- **Una sola cuenta, la de la API.** `conHabiles` suma `diasHabiles` a toda
  solicitud (no solo vacaciones) con el mismo criterio del kardex: los días que
  la persona debía trabajar según su horario, menos feriados. `GET
  /permisos/dias-habiles?desde&hasta[&empleadoId]` devuelve, antes de enviar,
  `diasHabiles` y `noLaborables` (los días del rango que no se trabajan:
  domingos, libres del horario y feriados). RR.HH. puede preguntar por otra
  persona; los demás, por sí mismos.
- **Web.** Nueva solicitud pide ese endpoint para el mes visible (pinta en
  gris los `noLaborables`, ya no "sábado y domingo") y para el rango elegido
  (el total dice "7 días hábiles"). Mientras la API no responde, cuenta lunes
  a sábado. Las listas ya decían "días hábiles" cuando el dato venía; ahora
  viene siempre.
- **App.** `habiles()` resta solo el domingo (o lo que diga la API); el
  calendario de rango deja elegir el sábado y pinta en gris los
  `noLaborables`, que la pantalla carga una vez para los próximos meses. Si el
  endpoint no existe (servidor viejo), se queda con lunes a sábado.
- **Detalle al aprobar.** En "Por aprobar", tocar la tarjeta (o "Ver el
  detalle") abre una hoja con quién pide (área y sucursal), qué pide y la
  pista, fechas, días hábiles, cuándo la envió, los pasos, quién aprobó la
  etapa 1, el motivo entero y el hilo de mensajes (`GET /permisos/:id`), con
  Rechazar y Aprobar al pie. RR.HH. sigue calificando el permiso al aprobar.
- **Push con la app abierta** refresca también la bandeja de "Por aprobar",
  no solo la campanita: el jefe ve la solicitud sin salir y volver.

**Consecuencias.** Un rango con domingo o feriado cuenta menos días que
antes en los permisos (las vacaciones no cambian). Los descuentos por días sin
goce no se tocan: siguen con su propia cuenta en Descuentos. App 2.6.1.
Guías: docs/28 y docs/30 §4.

## ADR-086 · El jefe de área ve la asistencia solo de su gente: `reportes.equipo`; el Dashboard es de toda la empresa (2026-10-23)

**Contexto.** Un solo permiso, `reportes.ver`, abría Reportes, Dashboard y
Timesheet, y en todo el sistema significaba "ve a toda la empresa" (el
equipo en vivo, Mi equipo, la app). Como el jefe de área lo tenía de fábrica
(ADR-029), un jefe veía el dashboard de toda la empresa y el timesheet
mensual de todas las sucursales. El usuario pidió "que el jefe de área no
pueda ver el dashboard, y en el Timesheet mensual que solo vea de su área o
equipo".

**Decisión.**
- **Permiso nuevo `reportes.equipo`** (grupo Equipo, de fábrica el jefe de
  área): Reportes y Timesheet mensual, pero solo de su gente según el
  organigrama (`AreasService.equipoDe`: quienes lo tienen en algún escalón de
  su cadena de mando, el mismo alcance de Mi equipo y la Agenda) y de sí
  mismo. Sin gente a cargo no ve a nadie.
- **`reportes.ver` pasa al grupo Empresa** (de fábrica RR.HH. y el admin) y
  sigue significando toda la empresa: Dashboard, marcaciones recientes, el
  equipo en vivo de todos, Mi equipo de toda la empresa, y lo mismo en la app.
  El jefe deja de tenerlo: el Dashboard desaparece de su riel y la API le
  responde 403.
- **La API acota, no la pantalla.** `GET /reportes` y `GET /reportes/excel`
  aceptan los dos permisos; sin `reportes.ver` el controlador suma
  `empleadoIds` (su equipo) a los filtros antes de construir el reporte, así
  cualquier filtro por sucursal o búsqueda queda dentro de su alcance. Los catálogos de los filtros (`/sucursales`,
  `/dispositivos/catalogo`) aceptan también `reportes.equipo`.
- **En la web**, Reportes y Timesheet se muestran con cualquiera de los dos
  permisos; el Dashboard solo con `reportes.ver`. El atajo "Reportes de mi
  equipo" del Inicio, con cualquiera de los dos.
- **Las configuraciones guardadas no cambian:** `reportes.equipo` es clave
  nueva (toma la fábrica) y nadie tenía `reportes.ver` por ajuste, así que al
  desplegar los jefes pasan solos a ver solo a su gente. Si RR.HH. quiere que
  un jefe vea toda la empresa, se lo da por persona en Configuración →
  Permisos.

**Consecuencias.** El jefe pierde también lo que dependía de "toda la
empresa": el bloque "Estado de mi equipo" del Inicio (usa `/dashboard/hoy`,
que es de toda la empresa) ya no le aparece; a su gente la sigue viendo en Mi
equipo y en el Timesheet. La ficha diaria con edición de marcas sigue siendo
de RR.HH. (`marcas.editar`). Documentado en el catálogo
(`libs/shared/src/permisos.ts`).

**Ajuste (mismo día).** "Tampoco debería ver asistencias, pero sí el
calendario de vacaciones y permisos": el jefe de área tampoco ve Reportes (el
tablero con minutos e informe) ni el día por día de una persona. Le queda el
Timesheet de su gente (sin minutos ni resumen: en la celda, "R" de llegó
tarde) y, al tocar a alguien, la ficha abre en "Vacaciones y permisos": el
calendario del año con las ausencias por tipo y cuántas solicitudes esperan,
sin el saldo (ADR-076), sin las observaciones de RR.HH. y sin el enlace a su
página. El atajo del Inicio lo lleva al Timesheet. Lo controla
`verAsistencia` en `app-ficha-asistencia` (= `reportes.ver`).

## ADR-087 · Timesheet mensual a toda la pantalla, por área, con foto y resumen por persona (2026-10-23)

**Contexto.** El Timesheet era una grilla chica (nombre y 31 celdas) que dejaba
media pantalla vacía, contaba como faltas los días que todavía no llegaron y no
decía nada más que el color de cada día. El usuario pasó una referencia (una
lista de personas con foto y "Área · Cargo · Sucursal" a la izquierda) y pidió
"toma el estilo con fotos, pero lo de la derecha con nuestro estilo", que use
toda la pantalla y que cada uno vea solo a su equipo. De dos bocetos eligió el
agrupado por área ("B me gusta").

**Decisión.**
- **Una fila por persona con su foto** (`app-avatar`), el nombre y debajo
  "Área · Cargo · Sucursal"; la API suma `cargo` al reporte. Tocar el nombre o
  un día lleva a su ficha de asistencia (`/reportes/empleado/:id`) con el mismo
  rango.
- **Agrupado por área**, con la barra del color del área, cuántas personas y los
  subtotales del grupo (puntualidad, minutos de retraso, faltas).
- **Un día por columna**, con la letra del día de la semana, los domingos y
  feriados en gris, el día de hoy marcado y los días futuros vacíos: el rango
  que se pide a la API termina hoy si el mes está en curso, así lo que falta no
  cuenta como falta.
- **Resumen por fila** al final: puntual (días, con barra sobre los hábiles),
  retraso en minutos, faltas, permisos y horas trabajadas contra las esperadas.
  Se calcula en la pantalla con los mismos días que muestran las celdas.
- **Filtros de pantalla**, porque la API ya acotó (ADR-086): área (solo quien ve
  toda la empresa; el jefe ve la etiqueta "Mi equipo"), sucursal, buscar por
  nombre y "Solo con novedades" (retraso, falta, marcas por revisar o
  incompletas). "Exportar Excel" baja el mes con el mismo alcance.
- **Toda la pantalla** (`pantallaCompleta` del shell) y estilos propios
  (`timesheet.css`); se quitaron las clases globales del timesheet viejo.

**Consecuencias.** El resumen de la fila puede diferir del de Reportes en los
bordes (el de Reportes lo calcula la API para el rango pedido); los dos usan los
mismos días. Un filtro por `empleadoId` combinado con el alcance del jefe se
resuelve como intersección (antes la segunda clave `id` pisaba a la primera).

## ADR-088 · El nombre que se muestra es el formal de la ficha, no el del biométrico (2026-10-23)

**Contexto.** `empleado.nombre` nacía del equipo biométrico ("Wilmer..loayza",
"Limbert Joel.Laurel", "Antonio.Ayo") y era lo que salía en todas las
pantallas, impresiones, Excel, avisos y en la app. Las 43 fichas activas de
producción ya tienen nombres y apellidos formales (vienen del ERP, ADR-047). El
usuario pidió: "para los nombres, desde ahora, para todos, debe mostrarse y en
las impresiones no manejar el nombre que se le dio en el biométrico, sino el
nombre formal: nombre 1, nombre 2, apellidos".

**Decisión.**
- **`empleado.nombre` pasa a ser el nombre formal**: "Nombres Apellido paterno
  Apellido materno" de la ficha, cuando tiene nombres y apellido paterno. Así
  cambia en todos lados de una vez: las más de cincuenta salidas de la API que
  leen `nombre` (reportes, timesheet, Excel, impresiones, equipo, dashboard,
  permisos, avisos, la app) no se tocan.
- **El nombre del biométrico se guarda aparte**, en `empleado.nombre_biometrico`.
  El receptor lo escribe cuando el equipo manda nombres (PUSH 3.x y operlog) y
  solo mueve `nombre` si todavía seguía al equipo (el placeholder "ID 5" o el
  nombre viejo del equipo); si la ficha ya puso el formal, no lo pisa.
- **La ficha manda**: al guardarla (RR.HH. o la sincronización con el ERP),
  `sincronizarNombre` recalcula `empleado.nombre` y renombra la cuenta
  (`usuario.nombre_completo`) de esa persona: el saludo, los autores de anuncios
  y comentarios y "Elige tu cuenta" dicen lo mismo. Sin nombre formal, vuelve al
  del biométrico.
- **Migración `20261023230000_nombre_formal`**: copia `nombre` a
  `nombre_biometrico`, pone el formal a quien tiene ficha y renombra sus cuentas.
  Corre sola en el deploy.

**Consecuencias.** Donde se comparaba por nombre (la importación del kardex de
vacaciones por Excel) ahora se compara con el formal, que es el que usa RR.HH.
Los nombres de las cuentas creadas con "Crear cuentas faltantes" ya salían de la
ficha. El nombre del biométrico sigue disponible para reconocer a la persona en
el equipo. La app muestra el formal sin cambios.

## ADR-089 · El Timesheet se imprime por área en hoja oficio apaisada, con las firmas (2026-10-23)

**Contexto.** El usuario pidió "en el Timesheet añadamos el imprimir para todas
las áreas, como quedamos: firma del empleado, firma del jefe de área y RR.HH.,
en hoja oficio". La hoja impresa de una persona (ADR-081) ya tenía membrete y
tres firmas; faltaba la del mes por área.

**Decisión.**
- **`/timesheet/imprimir?mes&sucursalId&area`**, abierto desde el botón
  "Imprimir" del Timesheet con los mismos filtros. **Una hoja oficio apaisada
  (330 × 216 mm) por área** (`@page timesheet`), con el membrete de RR.HH., el
  mes y el período, y el nombre del área con sus personas.
- **Una fila por persona**: N°, nombre formal y cargo, los días del mes con
  las mismas celdas de la pantalla (claras, para el papel), el resumen
  (puntual, retraso en minutos, faltas, permisos, horas) y la **columna "Firma
  del empleado"**. Al pie, las líneas para **Jefe de área** y **Recursos
  Humanos**, y la leyenda.
- **Mismos cálculos**: lo que comparten pantalla e impresión vive en
  `timesheet-datos.ts` (días del mes, celdas, resumen, grupos), así nunca
  difieren. El jefe de área imprime su equipo sin minutos ni resumen ("R",
  ADR-086); RR.HH. imprime toda la empresa o el área elegida.
- Las áreas con más filas que una hoja siguen en la siguiente con la cabecera
  repetida; las firmas van al final del área.

**Consecuencias.** El período de la hoja termina hoy si el mes está en curso,
igual que la pantalla. No hay nombre del jefe debajo de la línea (se firma
sobre "Jefe de área · nombre del área"); si se quiere el nombre, sale del
organigrama. Se imprime desde el navegador ("Guardar como PDF" para archivar).

## ADR-090 · Reportes a toda la pantalla, con tres gráficos de desempeño y la gente siempre a la vista (2026-10-23)

**Contexto.** El tablero por área (ADR-081 y anteriores) iba centrado a 1100 px
con media pantalla vacía, los filtros de sucursal eran pastillas y para ver a
las personas había que abrir un área. Tras el Timesheet nuevo (ADR-087) el
usuario pidió "mejoremos Reportes con el estilo que vamos manejando" y, de dos
bocetos, eligió el B (las áreas como columna a la izquierda y la gente a la
derecha) con los gráficos 1, 2 y 3 de seis propuestos.

**Decisión.**
- **Toda la pantalla y la barra del Timesheet**: Este mes / Mes pasado / rango
  libre en un mismo control, sucursal y biométrico como selectores (no
  pastillas), buscar por nombre o ID, Imprimir por área y Exportar Excel.
- **Tres gráficos arriba**, sin librería (barras y SVG propios):
  1. *Puntualidad por área* en barras horizontales con semáforo (verde desde
     70 %, naranja desde 50 %, rojo abajo), de mejor a peor; tocar una filtra.
  2. *Tendencia del período*: la puntualidad de cada día como línea, con el
     mismo período del mes pasado en gris punteado (segunda consulta a
     `/reportes` un mes atrás; si falla, la línea gris no va).
  3. *Quién destaca y quién preocupa*: las cinco personas más puntuales y las
     cinco con más faltas o retraso, con foto; tocar lleva a la ficha.
  El donut y "Faltas por día" se retiraron: lo que decían lo dicen ahora el
  pie (puntualidad general) y los gráficos 1 y 2.
- **Las áreas a la izquierda**, de peor a mejor asistencia, con la barra
  apilada y sus tres cifras; una elegida filtra la tabla y queda resaltada.
  **La gente a la derecha, siempre**: agrupada por área con subtotales, foto,
  nombre y "Cargo · Sucursal", puntualidad con barra, faltas, días con marca,
  retraso (y cuántas veces), sale antes, horas contra esperadas y "Ver ficha".
  Se ordena por cualquier columna dentro de cada área.
- **Mismos números que el Timesheet**: la puntualidad y el resumen por persona
  salen de `timesheet-datos.ts` (`resumir`), así las dos pantallas coinciden.
  Asistencia, faltas y horas de los subtotales siguen saliendo del `resumen`
  de la API.
- La impresión por área (`/reportes/imprimir`), el Excel y el estado en la URL
  (período, filtros, área elegida) se conservan tal cual.

**Consecuencias.** `primeng/chart` ya no se usa en Reportes. Los gráficos 4, 5
y 6 propuestos (mapa de calor semana × día, hora de llegada, contra el mes
pasado en cifras) quedan para el Dashboard si se piden.

**Ajuste (mismo día): la tendencia es interactiva.** "Debería ser algo
interactivo, para ver por días, y ver que acá y por acá siempre tendemos más
atrasos." Cada día del gráfico 2 es un punto del color de su puntualidad
(semáforo) con la letra del día de la semana debajo, así se ven los patrones
(los lunes, los sábados). Pasar por un día muestra sus números (puntuales,
retrasos y minutos, faltas, por revisar, y el mismo día del mes pasado);
tocarlo abre debajo quiénes llegaron tarde (con sus minutos) y quiénes
faltaron, cada uno enlazado a su ficha.

## ADR-091 · La credencial digital de la app: carnet 54:86 en 3D con QR que vence a los 30 s (2026-10-23)

**Contexto.** En Mi perfil la tarjeta "Credencial" era chica y, al tocarla, abría
la hoja "Código de acceso" con un QR fijo (`GEMMATEX|id|código|ventana`), sin
firma: una captura de pantalla servía para siempre. El usuario trajo el
prototipo `prototipo_credencial.html` y la especificación `PROMPT_CREDENCIAL.md`
(carpeta `~/Documents/APP-ASISTENCIA/CREDENCIAL/`) para hacerla "como un carnet".

**Decisión.**
- **Dónde.** La tarjeta chica de Mi perfil sigue igual; al tocarla se abre la
  credencial **a pantalla completa** como diálogo (no es una ruta):
  `apps/movil-v2/lib/features/perfil/credencial_page.dart`. Se cierra con la X,
  tocando el fondo o con Atrás. La hoja "Código de acceso" desaparece.
- **La tarjeta.** Proporción 54:86, ancho `min(360, 88 % del ancho, (alto − 190) × 0,628)`
  (−150 en pantallas de menos de 760), radio 22, caras blancas. Frente: logo
  completo arriba a la izquierda, nombres y apellidos en dos líneas azules a la
  derecha, sucursal y "CI …", la franja azul del cargo (del 40 % al borde), la
  foto cuadrada con aro blanco centrada con la franja, "Nº 0001" y "Vigente"
  parpadeando (o "Suspendida" en rojo, fija, cuando el empleado está de baja).
  Reverso: logo, leyenda de GEMMATEX TEXBOL S.R.L., fila CI | Celular, el QR,
  "Se renueva en N s" y la franja "CREDENCIAL PERSONAL E INTRANSFERIBLE".
  Brillo tornasol (color dodge al 20 %) y reflejo (soft light) que siguen la
  inclinación; sombra en el piso.
- **Interacción.** Entra desde abajo girada y chica (0,8 s, `Cubic(.2,1.25,.4,1)`);
  se inclina con el dedo (±35° en Y, ±25° en X) y vuelve con resorte
  (`Cubic(.2,1.4,.4,1)`); un toque sin arrastrar la gira. Botón "Ver QR / Ver
  tarjeta" como alternativa a los gestos. Con "reducir movimiento": sin entrada,
  resorte de 200 ms y "Vigente" quieto. Lleva `Semantics` con el nombre.
- **El QR es un token firmado.** `GET /mi-ficha/credencial/token` devuelve
  `GX1.<empresa>.<empleado>.<vence>.<firma>` (HMAC-SHA256 recortado a 22
  caracteres; 45 caracteres en total para que el QR sea legible), válido
  **30 s**. La app pide uno nuevo **cada 10 s** mientras el reverso está a la
  vista; sin internet sigue mostrando el último con "Sin conexión · el código
  puede no ser aceptado". El secreto se genera una vez por empresa y vive en
  `ajuste` (`credencial.secreto`): sin variables de entorno nuevas.
  `POST /accesos/validar { token }` (cualquier sesión de la empresa; pensado para
  portería) responde `{ valido, motivo, empleado: { id, nombre, codigo, fotoUrl, area } }`;
  si reconoce al empleado pero el código venció, devuelve igual sus datos para
  que quien revisa compare la cara con la foto.
- **Datos.** Salen de `GET /mi-ficha`, que ya traía todo: `ficha.nombres`,
  `apellidoPaterno`, `apellidoMaterno`, `ci`, `telefono`, `cargo`, `fotoUrl`,
  `sucursal.nombre`, `pin` y `activo` (`credencialVigente`). Si la ficha no tiene
  nombres y apellidos, se reparte el nombre formal (los dos últimos son apellidos).
- **Fuera de alcance, a propósito.** El botón "Probar otra foto" del prototipo
  era solo para la demo. Subir el brillo de la pantalla al mostrar el QR necesita
  un paquete nuevo: se pregunta antes (ver [[librerias-con-aprobacion]]). La
  foto con fondo quitado (`fotoCredencialUrl`) queda para después; mientras,
  se usa la foto de perfil enfocada arriba (`Alignment(0, −0.56)`).

**Consecuencias.** Una captura del QR deja de servir a los 30 s. Portería
necesita sesión en la app o la web para validar. Con el empleado dado de baja
la credencial dice "Suspendida" y el reverso no muestra QR (la API responde 403
al pedir el token). Las acciones de uso quedan como `perfil.credencial` (abrió
la credencial) y `perfil.qr` (vio el QR).

## ADR-092 · Los avisos al celular se eligen en la app y el cumpleaños del equipo avisa a las nueve (2026-10-23)

**Contexto.** El prototipo tenía cinco interruptores en Configuración →
Notificaciones; la app solo tenía los dos recordatorios locales (entrada y
salida), porque los otros tres necesitaban backend (ADR-069). El push (ADR-077)
mandaba todos los avisos de la campana sin distinguir tipo y el cumpleaños del
equipo no existía. El usuario: "también estas notificaciones nos faltan en la
versión mobile".

**Decisión.**
- **Preferencias en la cuenta, no en el celular.** `usuario.avisos_push`
  (JSON, NULL = todo prendido) con tres claves: `solicitudes`, `anuncios`,
  `cumpleanos`. `GET/PUT /notificaciones/avisos`. Valen para todos los
  celulares de la persona y sobreviven a reinstalar la app.
- **Solo recortan el push.** El planificador de Firebase salta los avisos
  cuya plantilla pertenece a un interruptor apagado (solicitudes:
  `permiso_pendiente`, `permiso_pendiente_rrhh`, `adelanto_pendiente`,
  `hora_extra_pendiente`; anuncios: `anuncio_nuevo`, `anuncio_recordatorio`).
  La campana de la web y de la app sigue mostrando todo: apagar un aviso es
  no querer que el celular suene, no dejar de enterarse.
- **"Cumpleaños del equipo", a las 09:00 de la empresa.** Un planificador
  nuevo (`CumpleanosService`, cada cinco minutos) crea el aviso
  `cumple_equipo` con quienes cumplen ese día entre la gente cercana de cada
  persona: su área, su equipo si es jefe (ADR-024) y toda la empresa para
  quien tiene `agenda.todos`, la misma regla de los cumpleaños del Inicio y
  la Agenda. Nadie recibe el de su propio cumpleaños; con el interruptor
  apagado ni se crea. Lo avisado queda en el outbox (`payload.fecha`), así
  un reinicio después de las nueve no lo repite.
- **En la app**, los tres interruptores van debajo de los dos recordatorios,
  con los textos del prototipo; "Solicitudes por aprobar" solo se muestra a
  quien aprueba (`permisos.aprobar`, `permisos.gestionar` o
  `adelantos.aprobar`). Cambian al instante y se guardan en la cuenta; si la
  API falla, vuelven y avisan.

**Consecuencias.** Migración `20261024000000_avisos_push`. La web no tiene
interruptores (sus avisos son la campana, no suenan). Los recordatorios de
entrada y salida siguen siendo locales del celular (ADR-069).

## ADR-093 · La clave inicial se cambia al primer ingreso (2026-10-23)

**Contexto.** Para el lanzamiento se crearon 36 cuentas con una clave inicial
por persona, que Sistemas manda por WhatsApp. Hasta hoy nada obligaba a
cambiarla: mientras la persona no lo hiciera, quien conociera esa clave podía
entrar por ella. El usuario: "dale con el cambio de clave al primer ingreso".

**Decisión.**
- `usuario.debe_cambiar_clave` (migración `20261024010000_debe_cambiar_clave`;
  al aplicarla queda en verdadero para toda cuenta que **nunca entró**, es
  decir las recién creadas). Se pone en verdadero cada vez que un admin fija
  una clave: crear cuenta, "crear cuentas faltantes" y reset de contraseña
  desde la web. Se limpia cuando la persona cambia la suya
  (`POST /auth/cambiar-password`). El reset por CLI no la fuerza (es para los
  administradores).
- Viaja como `debeCambiarClave` en `/auth/me` y en el login, igual que
  `terminosPendientes`. Es la pantalla la que lo exige, no la API (como los
  términos): primero la clave, después los términos.
- **Web:** el diálogo de cambiar contraseña de siempre, en modo obligatorio
  (título "Elige tu contraseña", sin X ni Cancelar, sin cerrar con Escape ni
  tocando afuera), se abre solo desde el shell. **App:** pantalla
  `/cambiar-clave` a la que el router manda antes que a los términos; solo se
  sale con "Salir y entrar después".

**Consecuencias.** Las 36 cuentas nuevas y `josegutierrez@` piden clave al
primer ingreso tras desplegar; las que ya entraron (admin@, jhammil, joel,
carlos, rrhh) no. App 2.7.2.

## ADR-094 · Una sola estética en la web: la de la ficha de asistencia (2026-10-24)

**Contexto.** El usuario puso lado a lado la ficha de asistencia (ADR-081) y el
Reporte (ADR-090): "¿se nota la diferencia?". El Reporte, el Timesheet (ADR-087)
y /app pedían la fuente 'Nunito Sans', que la web nunca carga (no hay archivos
ni enlace), así que cada computadora ponía la suya; además usaban negritas
800/900 en casi todo, tarjetas con barra de color a la izquierda, cabecera de
tabla gris y sus propios grises. La ficha usa la fuente global, pesos 700/800 y
tarjetas planas con los tokens gx. Él: "nos quedemos con la estética de [la
ficha]".

**Decisión.**
- La referencia visual de la web es la ficha de asistencia: fuente global (la
  lista del sistema de `styles.css`; ninguna pantalla de la web declara
  'Nunito Sans'), tarjetas blancas con borde `#eae8e3` y radio 16 px, títulos
  de tarjeta 14 px/800 en marino, negritas 700 para nombres y 800 para cifras
  (nada en 900), líneas de tabla `#f0eee9` sin cabecera gris, controles de
  38 px con el activo en marino, colores de texto gx (verde `#2e7d32`, naranja
  `#a34a00`, rojo `#b3261e`; las barras y puntos de los gráficos conservan los
  tonos vivos).
- El título de página sigue en el azul de la marca (`#0049b2`), a 24 px/800.
- El color del área va como un punto junto al nombre, no como borde de la
  tarjeta (coherente con "sin pastillas").
- Reporte, Timesheet y /app ya cumplen; toda pantalla nueva o rediseño parte de
  estas reglas.

**Consecuencias.** Reporte y Timesheet se ven iguales a la ficha en cualquier
computadora. Si algún día se quiere la fuente de la app en la web, hay que
cargar sus archivos (están en `apps/movil-v2/assets/fonts`) y hacerla global,
nunca por pantalla.

## ADR-095 · La app del celular llega al iPhone como web instalable (PWA) (2026-10-26)

**Contexto.** El APK solo sirve para Android. Para iPhone, Apple obliga a
pasar por sus canales: App Store (listada o "sin listar", sin caducidad),
TestFlight (cada versión vale 90 días) o instalar desde Xcode (7 días, solo
para probar); todos piden la cuenta Apple Developer (99 USD al año) y una
Mac, y el programa Enterprise exige 100 empleados. El usuario eligió empezar
por la opción sin Apple: "Entonces la 1, probemos la 1".

**Decisión.**
- La misma app Flutter se compila para web (`flutter build web --release
  --base-href /movil/`) y se sirve en **asistencia.gemmatex.store/movil/**.
  En el iPhone se abre en Safari y se agrega a la pantalla de inicio: queda
  con ícono, a pantalla completa y con las mismas pantallas que en Android.
- Los archivos viven **fuera del repo**, como /descargas: en producción en
  `/srv/gemmatex/apps/movil-web` con el enlace `/var/www/asistencia/movil`
  (deploy.sh lo excluye del rsync y lo recrea); en dev, el volumen
  `MOVIL_WEB_DIR` (por defecto `../../movil-web`) que Caddy sirve en /movil.
- Rutas con `#` (la estrategia por defecto de Flutter web): así el servidor
  solo responde `/movil/` y nada choca con el `index.html` de la web Angular.
- `web/index.html` y `web/manifest.json` llevan el nombre, el color de la
  marca, los metadatos de iPhone (`apple-mobile-web-app-capable`,
  `apple-touch-icon` de 180 px) y los íconos hechos del mismo ícono de
  Android (Gx sobre blanco; los *maskable* con más margen).
- Lo que cambia respecto al APK: **sin huella ni rostro** (`local_auth` no
  existe en web; las llamadas ya estaban en try/catch y la app dice que el
  celular no tiene huella), **sin avisos push por ahora** (`push.dart` ya
  salta Firebase en web; iOS 16.4+ los permite para una PWA agregada al
  inicio, queda como fase 2), y la sesión vive en el almacenamiento del
  navegador (`flutter_secure_storage` web).
- /app explica los pasos para iPhone junto a los de Android.
- **La API prefiere `Authorization: Bearer` sobre la cookie.** Como la app web
  vive en el mismo sitio que la web Angular, en un mismo navegador conviven la
  cookie de la web y el token de la app; con la cookie primero, la app quedaba
  como sesión "web" sin celular ("Entra desde la app del celular para marcar",
  visto el 2026-10-26 al probar en la computadora). El Bearer es la sesión que
  el cliente eligió a propósito; la cookie es ambiente. La web Angular nunca
  manda Bearer, así que no cambia nada para ella.
- En la web instalable el celular se registra como "iPhone (Safari)" o
  "Android (navegador)" con plataforma `ios`/`android` (lo dice
  `defaultTargetPlatform`), no como "Navegador"/`web`: así RR.HH. lo reconoce
  en Configuración → Celulares y aplican las mismas reglas de activo/pendiente.

**Consecuencias.** Ningún iPhone queda afuera del lanzamiento, sin costo ni
revisión de Apple, y cada versión llega al instante. Si más adelante quieren
huella y push nativos, el camino es TestFlight → App Store sin listar con la
Mac del usuario; la PWA no se pierde (misma app).

## ADR-096 · Permiso por horas y medio día con su mitad (2026-10-29)

**Contexto.** El brief de la app (§7.8, el de "Agua") pedía que el medio día
dijera "Sale a las" y "Hasta las", y el diseño del motor (docs/04 §9) decía
"Permiso medio día → media jornada esperada". Se hizo solo el interruptor
"Es medio día" (0,5) y el motor liberaba el día entero con cualquier permiso
aprobado. En producción ya pasó: el permiso Nº 56 del 28/10 se pidió "de 16:00
a 18:30", tuvo que entrar como medio día y RR.HH. lo aprobó sin goce (0,5 día
por 2 h 30 min). El usuario lo revisó el 2026-10-29 y decidió: "Se descuentan
las horas exactas", la propuesta "así como pusiste", "No a cuenta vacación" y
"coordinemos con la sesión ERP".

**Decisión.**
- **Lo que dura** una solicitud de un solo día: *Día completo*, *Medio día*
  (la mañana o la tarde) o *Unas horas* ("Sale a las" / "Vuelve a las"). Con
  varios días, siempre días enteros. Igual en la web, la app y la corrección
  de RR.HH.
- **Unas horas, solo en permisos:** nunca vacación ni a cuenta de vacación (la
  API lo rechaza al pedir, al registrar, al calificar y al corregir). Tienen
  que caer en el horario de ese día, sin taparlo entero y con un tope de 8 h;
  un día por permiso (el choque de fechas de siempre lo asegura).
- **Se guardan** `hora_desde`, `hora_hasta` y `minutos`: los minutos del
  horario de ese día que caen dentro, **sin el almuerzo** (12:00 a 15:00 con
  almuerzo de 13:00 a 14:00 son 2 h). Se calculan al pedir y al corregir.
  `GET /permisos/horas` da el horario del día y esa cuenta, para mostrarla
  antes de enviar. El medio día guarda `mitad` ('manana' | 'tarde'); los de
  antes quedan sin mitad y cubren el día entero, como siempre.
- **Motor.** El día sigue laborable y solo se espera lo que el permiso no
  cubre (`eventosConPermiso`):
  - un bloque entero dentro del permiso no se espera (medio día: la mañana es
    el primer bloque y la tarde, del segundo al final; con un solo bloque, su
    mitad);
  - si toma el comienzo de un bloque, la entrada se espera al terminar el
    permiso; si toma el final, la salida, al empezar;
  - si cae en medio de un bloque, se esperan la salida y el regreso del
    permiso (roles `salida_permiso` y `entrada_permiso`): agarran esas marcas
    para que no se confundan con las del almuerzo, salir antes o volver tarde
    cuenta como en el almuerzo, y ese hueco no cuenta como trabajado aunque no
    se marque;
  - las horas extra se miden contra el horario entero: quien tenía permiso y
    trabajó igual no hizo horas de más;
  - sin ninguna marca sigue siendo falta (la otra parte se trabaja); con medio
    día de permiso es inasistencia de **medio día** en las sanciones.
  El resumen cuenta el medio día como 0,5 y los permisos por horas en
  `permisosHoras`, no en días. La ficha y el día dicen "Permiso de 16:00 a
  18:30"; el tablero y Mi equipo lo dan por "con permiso" mientras dura.
- **ERP.** El permiso por horas no va como licencia (Frappe no tiene licencias
  por horas; si uno de días se corrige a horas, su licencia se anula). El medio
  día sigue como licencia con `half_day`, y ese día no va como asistencia.
- **Planilla (contrato E7, con la sesión ERP).** Las horas sin goce del mes van
  con "Mandar" de Descuentos: `integration_unpaid_hours(year, month, hours)`,
  una línea por permiso (`date`, `from`, `to`, `hours`, `reason`, `permit`), el
  mes entero por persona, y cada envío reemplaza al anterior. La boleta las
  guarda en `custom_gx_unpaid_hours`, ya cruzadas (el día 31 no descuenta, un
  día ya entero sin goce tampoco, un medio día sin goce deja como mucho 4 h),
  y descuenta **solo el básico: básico ÷ 240 por hora** (decisión del usuario
  en la sesión ERP), que baja el total ganado, los aportes y el RC-IVA. La app
  hace los mismos cruces (`horasSinGoceMes`) y el control de cada día avisa si
  la boleta no coincide ("Días u horas sin goce distintos").

**Consecuencias.** Un permiso de dos horas ya no cuesta medio día de sueldo ni
deja libre el día entero. El permiso Nº 56 de producción sigue como estaba
(medio día sin goce): pasarlo a horas es una corrección de RR.HH. después del
deploy. Las versiones viejas de la app siguen pidiendo medio día sin mitad
hasta que se actualicen (APK 2.8.0).

## ADR-097 · Matriz de aprobación de permisos: visto bueno de la sede (2026-10-29)

**Contexto.** Gerencia armó con el organigrama v13 (borrador del 29/10/2026)
una matriz de aprobación de permisos: 1) visto bueno de quien coordina el día
a día, 2) aprueba el jefe directo, 3) si no está, su superior, 4) si tampoco,
el Consejo de Jefaturas; todo permiso se notifica a Gerencia General, RR.HH. y
Emma Valdez de Gutiérrez; RR.HH. registra. El usuario decidió (29/10): RR.HH.
**sí** puede rechazar después del jefe; el permiso vale en la asistencia desde
que aprueba el jefe; a Emma Valdez de Gutiérrez se le crea cuenta; el visto
bueno se configura **por cargo**. Se hace por fases; esta es la primera.

**Decisión (fase 1: visto bueno).**
- Cada cargo del catálogo puede decir **de qué cargo lleva visto bueno**
  (`vistoBuenoDe`, Configuración → Cargos): Cajero, Encargado de Almacén de
  sucursal y asesores de sucursal → Encargado Operativo de Sucursal; Técnico
  Especialista → Coordinador de Soporte Técnico. Se valida que sea otro cargo
  del catálogo y se corrige al renombrar.
- Lo da quien ocupa ese cargo **en la misma sede** que quien pide y tiene
  cuenta; si en esa sede no hay, los **suplentes** de ese cargo (el interino);
  si tampoco, nadie: la solicitud va directo al jefe y se avisa a quien está
  arriba de ese cargo (`permiso_sin_visto_bueno`). Se decide al crear y queda
  escrito en el permiso (`vistoBuenoUsuarioIds`, `vistoBuenoVia`), como el
  aprobador de la etapa 1.
- Mientras espera, el permiso sigue `solicitado`; el jefe no lo ve en su
  bandeja ni puede aprobarlo ("Falta el visto bueno"). `POST
  /permisos/:id/visto-bueno` lo da (`vistoBuenoPor`, `vistoBuenoEn`) y recién
  ahí avisa al jefe. Quien lo da también puede negarlo: rechazo en la etapa
  `visto_bueno`. RR.HH. puede destrabarlo (queda auditado). Quien coordina la
  sede no pasa a "Jefe de área": ve "Por aprobar" (web y app) cuando tiene
  visto buenos por dar, y su historial suma esas solicitudes.
- La cadena de mando prefiere a los de la **misma sede** cuando un cargo lo
  ocupan varias personas: el operador de almacén de Santa Cruz lo aprueba el
  encargado de almacén de Santa Cruz, no los seis de todas las sedes.
- Se ve en la lista, el detalle (paso "Visto bueno"), el historial, la hoja
  impresa ("Vo. Bo.") y la vista previa de Nueva solicitud.

**Consecuencias.** En producción el visto bueno no cambia nada hasta que se
marque en Configuración → Cargos qué cargos lo llevan (y se cargue el
organigrama v13). Al guardar Cargos, la sincronización de roles puede pasar a
Trabajador a encargados de almacén que dejan de aprobar a gente de otras
sedes. Quedan para las fases siguientes: el jefe que aprueba vale en la
asistencia y elige quién cubre, RR.HH. registra (o rechaza), avisos por cargo y
a la lista fija, ausencias con el superior y el Consejo de Jefaturas, y la
anticipación de 48 horas.

## ADR-098 · Organigrama v13 en el catálogo de Cargos (2026-10-30)

**Contexto.** El organigrama 2026-2027 v13 (borrador del 29/10/2026) y su
matriz de permisos traen nombres, niveles y dependencias nuevas. El usuario
pidió armarlo **mejorando lo nuestro**: el catálogo de Configuración → Cargos
ya decide quién aprueba (ADR-024), así que el v13 se carga ahí y se maneja
desde la app, sin un sistema aparte.

**Decisión.**
- **Niveles como el v13:** Gobierno (accionistas y directorio, sin número),
  Nivel 1 Gerencia General, 2 Jefaturas de área, 3 Jefes y encargados de
  unidad, 4 Coordinadores y especialistas, 5 Ejecución y atención
  (`libs/shared/src/organigrama.ts`). Los del v12 guardados
  (`tactico_gestion`, `tactico_coordinacion`, `operativo_supervision`) se leen
  como Nivel 3 hasta que se vuelva a guardar el catálogo.
- **Red de sucursales:** cada cargo de sucursal depende del jefe de su área
  (el color del organigrama) y el Encargado Operativo de Sucursal de su sede da
  el visto bueno (ADR-097): Cajero → Jefe de Tesorería y Cajas; asesores →
  Jefe Comercial y Ventas; Encargado de Almacén (sucursal) → Jefe de
  Operaciones. Las sucursales no tienen operador de almacén: el de Santa Cruz
  (León Apaza) sigue como el Operador de Almacén del v13, bajo el Encargado de
  Almacén Llojeta (decisión del usuario).
- Los cargos que se parten en dos llevan la sede o el lugar en el nombre
  (Encargado de Almacén Llojeta / (sucursal); Asesor Comercial Digital
  (oficina central) / (sucursal)).
- Decisiones del usuario sobre el v13: Joel Laurel (era Jefe Nacional de
  Ventas) pasa a Jefe Comercial y Ventas; Noel Choque (era Líder de
  Transformación Organizacional) pasa a Responsable de Inteligencia de Mercado
  y Gestión Comercial, **a la par** del Jefe Comercial y Ventas (depende del
  Gerente General, Nivel 2), no debajo como decía la matriz.
- El cambio se aplica con `~/Documents/APP-ASISTENCIA/organigrama/aplicar-v13.py`
  por la API de Cargos (sin `--aplicar` solo muestra lo que haría): renombra
  (las fichas siguen al nombre), guarda el catálogo, pasa a cada quien a su
  cargo nuevo y vuelve a guardar para que los roles sigan a la cadena.

- **3 · Organigrama se dibuja como el v13** (`organigrama-lienzo.ts`, sin
  dependencia nueva; reemplaza el árbol de PrimeNG): una franja por nivel con su
  nombre fijo a la izquierda, cada caja del color de su área, staff y externos
  pegados a su jefe con línea discontinua, hojas de distinto nivel apiladas en
  una columna, y la **red de sucursales**: el cargo que da el visto bueno en
  varias sedes (Encargado Operativo de Sucursal) arma una columna por sede con
  su equipo debajo, el visto bueno punteado y una línea del color del área desde
  el jefe de cada fila (Tesorería → cajeros, Comercial y Ventas → asesores,
  Operaciones → almacén). Leyenda de áreas y líneas, zoom y "Ver todo"; se sigue
  arrastrando gente entre cargos y tocando un cargo para ver su detalle.
- **Navegación del organigrama** (pedido del usuario): la mano (arrastrar el
  fondo o una caja mueve el dibujo para todos lados), la rueda del ratón acerca
  o aleja donde está el puntero (25 % a 160 %), y llevar a una persona es con
  eventos de puntero, no con el arrastre del navegador: se la toma del asa
  (ícono de mover) o manteniéndola apretada un momento (350 ms); arrastrar sobre
  un nombre sin tomarlo mueve el dibujo, porque en la primera versión
  arrastrar el dibujo sobre un nombre cambió de cargo a dos encargados sin
  querer. Una etiqueta con su nombre sigue al puntero y dice a qué cargo va, la
  caja de abajo se marca, el dibujo y la página se corren solos cerca del
  borde, Esc cancela y al soltar aparece "Deshacer" por 10 segundos. Anda igual
  con el zoom y en pantallas táctiles.

**Consecuencias.** En producción el cargo de casi todos viene del ERP
(`camposErp` incluye `cargo`): los nombres nuevos y las personas que cambian de
cargo también hay que hacerlos en el ERP, o la sincronización los marca como
"cargo fuera del organigrama". Los avisos a cada área (el "notificado propio"
de la matriz) y a la lista fija quedan para el paso siguiente.

**Revisión del 2026-10-30** (revisor aparte, cada hallazgo comprobado en el
código; arreglado el mismo día):
- Dibujo: la red de sucursales ya no desaparece si quien da el visto bueno no
  tiene jefe a la vista (sin "Reporta a" o con la cadena vacante escondida):
  queda como una cabeza más; lo que depende de él sin visto bueno va por sede
  con línea sólida. Staff y externos siempre en la franja de su jefe; las hojas
  apiladas de arriba abajo; un cargo fuera del catálogo sin jefe va al nivel 5;
  una red que nace en el nivel 5 no se sale de las franjas. Con el catálogo v12
  guardado, un cargo "gobierno" que es jefatura (el Gerente General) se lee
  como Nivel 1.
- Pantalla: centra una sola vez (antes volvía al medio después de cada
  cambio); "Deshacer" devuelve también el área; la mano sigue un solo puntero
  y se suelta si se soltó afuera; varios giros de rueda seguidos no corren el
  punto; el trackpad mueve con dos dedos y acerca con el pellizco.
- Permisos (ADR-097): un solo aviso por persona cuando falta quien dé el
  visto bueno; dar o negar el visto bueno (y rechazar) solo cambia la
  solicitud si sigue en esa etapa; nadie aprueba ni da el visto bueno a su
  propio permiso, aunque sea RR.HH.; `vistoBueno: 'negado'` cuando se negó;
  el historial por fecha de firma incluye los visto bueno; RR.HH. ve en su
  bandeja lo que lleva más de un día esperando el visto bueno, para
  destrabarlo.
- La app y la web nombran el visto bueno al pedir, en el Inicio y en el
  kardex (con sus acciones); quien solo daba visto buenos no queda en un "Por
  aprobar" vacío.

## ADR-099 · El jefe aprueba y vale; RR.HH. registra con la hoja firmada (2026-10-30)

**Contexto.** La matriz de aprobación (organigrama v13) dice que RR.HH.
registra y no aprueba. El usuario lo fijó como regla: "RRHH debe registrar.
Ahí es donde termina todos los flujos. Debe hacer firmar la hoja de permiso o
vacación y ya", y "debería llegarle también a RRHH para que vea que hay
permisos por aprobar, pero que para registrar tenga el flujo completo". Ya
había decidido (29/10) que el permiso vale desde que aprueba el jefe y que
RR.HH. puede rechazar. El 30/10 eligió que RR.HH. **no destraba** (solo mira y
registra al final) y que los avisos de RR.HH. le lleguen **solo al rol RR.HH.**

**Decisión.**
- Estados (sin migración): `aprobado_jefe` es "Aprobado" y **vale** en la
  asistencia, el calendario, la agenda y "de vacaciones hoy"
  (`PERMISO_VALE`, `apps/api/src/permisos/permiso-vale.ts`); `aprobado` es
  "Registrado" y recién ahí cuenta para el saldo de vacaciones, la planilla y
  el ERP. Los días con permiso no se mandan como asistencia al ERP, así que
  entre la aprobación y el registro el ERP no recibe nada de ese día.
- `POST /permisos/:id/aprobar` es solo la etapa del jefe (o de alguien arriba
  en su cadena). `POST /permisos/:id/registrar` `{ hojaFirmada, calificacion? }`
  es el cierre de RR.HH.: solo con el flujo completo (aprobado por el jefe, o
  sin jefe y con el visto bueno) y con la hoja firmada; sin jefe, aprueba y
  registra de una vez. RR.HH. ya no da el visto bueno ni aprueba por el jefe;
  nadie aprueba ni registra lo suyo. Rechazar al registrar deja de valer.
- RR.HH. se entera al pedir (`permiso_en_curso`) y lo ve en "En curso"
  (`GET /permisos/en-curso`); al aprobar el jefe le llega "por registrar".
  Los avisos de RR.HH. van al rol `rrhh` (si no hay nadie, a los admin), y
  en la etapa de registro (detalle, hoja impresa, "Nueva solicitud" y el
  organigrama) figura solo ese rol: los admin no (pedido del usuario).
- Avisos de la matriz al aprobar el jefe (`permiso_aviso`, solo para que se
  enteren): el "notificado propio" de cada cargo, en Cargos → "Avisar también
  a" (`CargoDef.avisarA`), y la lista fija "Todo permiso aprobado se avisa a"
  (ajuste `avisos_permisos`: cargos y personas; la matriz pide Gerencia
  General, RR.HH. y Emma Valdez de Gutiérrez; RR.HH. ya se entera siempre).
  El jefe que aprobó se entera si RR.HH. no lo registra
  (`permiso_no_registrado`). `aplicar-v13.py` carga la columna de la matriz.
- La web: "Registrar" (imprimir la hoja, "La hoja está firmada", calificar)
  en la bandeja y el detalle; "Por registrar" y "En curso" para RR.HH.;
  estados "Aprobado · falta registrar" y "Registrado"; el último paso del
  camino es "Registro". La app muestra los mismos estados y no registra: la
  hoja se imprime y firma desde la web.
- La hoja impresa es el documento final: registrar es firmarla y archivarla
  en el legajo (pedido del usuario: "registrar significa que lo va a archivar
  con la firma"), sin filas pendientes. El mismo día ADR-100 sumó la
  confirmación de RR.HH. antes de imprimir: la hoja que se firma dice
  "ESTADO: CONFIRMADO".
- El saldo de la hoja y del detalle pide la previa con `excluirId` (la
  solicitud misma): antes se contaba "en trámite" y además se descontaba,
  y una vacación de 4 días con saldo 0 salía "Posterior: -8".

**Consecuencias.** Al desplegar, los permisos que ya estén en `aprobado_jefe`
pasan a valer en la asistencia y RR.HH. los cierra con "Registrar". La app
2.8.0 de RR.HH. recibe un mensaje si intenta la aprobación final. Faltan: la
cuenta de Emma Valdez (y sumarla a la lista fija), que el jefe elija quién
cubre, que el permiso del Jefe de RR.HH. lo registre el de Adm. y Finanzas,
las ausencias (superior y Consejo de Jefaturas) y las 48 horas.

## ADR-100 · RR.HH. confirma y el solicitante envía la hoja firmada (2026-10-30)

**Contexto.** Con ADR-099 RR.HH. imprimía la hoja, la hacía firmar y la
registraba. Al ver la hoja el usuario preguntó si hacía falta una etapa más y
lo definió así: "Jefe aprueba. RRHH confirma el permiso. Ese momento se envía
la notificación y por la app que debe firmar el documento", con la opción de
que el solicitante imprima la hoja, la firme y la mande por la app para que
RR.HH. la registre. Firman todos los del flujo según el puesto: "Solicitante,
su encargado de sucursal en caso de este... todos los que interactúan y pasan
el flujo".

**Decisión.**
- Sin estado nuevo (las apps viejas siguen viendo `aprobado_jefe` como
  aprobado): `permiso.confirmado_en`/`confirmado_por_id`. `aprobado_jefe` sin
  confirmar es "Aprobado · falta confirmar"; confirmado sin hoja, "Confirmado ·
  falta la hoja firmada"; con hoja, "Confirmado · falta registrar"; `aprobado`
  sigue siendo "Registrado". Lo que vale (`PERMISO_VALE`), el saldo, la planilla
  y el ERP no cambian.
- `POST /permisos/:id/confirmar` (RR.HH., nunca lo suyo, solo con el flujo
  completo): la calificación del permiso pasa de registrar a confirmar, para
  que la hoja que se firma ya tenga el tipo final. Sin jefe, confirmar es la
  aprobación (pasa a `aprobado_jefe` y avisa al área y a la lista fija). Al
  solicitante le llega `permiso_confirmado` ("Firma tu hoja").
- La hoja firmada (`permiso_hoja`, bytes en la base como las fotos): `PUT
  /permisos/:id/hoja-firmada` (foto o PDF hasta 5 MB, en base64; la manda el
  solicitante o RR.HH. si la escaneó; se reemplaza hasta el registro; avisa
  `permiso_hoja_firmada` a RR.HH.) y `GET` para verla (quien ve el hilo).
- `POST /permisos/:id/registrar` solo con lo confirmado y con la hoja enviada,
  o `hojaFirmada: true` si RR.HH. la tiene en papel.
- La hoja impresa: "ESTADO: CONFIRMADO" y el cuadro con la confirmación de
  RR.HH. resuelta (la hoja y el registro no son filas: son lo que se hace con
  ese papel); reimpresa registrada, "REGISTRADO" con la fila del registro. Los
  casilleros de firma, como antes, uno por cada uno del flujo.
- La web: "Confirmar" y "Registrar" en la bandeja y el detalle (al registrar se
  ve la hoja enviada o se marca la de papel), la caja "Hoja firmada" en el
  detalle (imprimir, enviar foto o PDF, ver y cambiar), seis pasos en el
  recorrido (Enviada, Visto bueno, Jefe, Confirmación, Hoja firmada, Registro)
  y en las filas de la lista sin "Enviado" cuando no caben. La app 2.9.0:
  "Imprimir la hoja" (abre la de la web en el navegador, lista para imprimir o
  guardar en PDF; sin librerías nuevas) y "Enviar la hoja firmada" (foto de la
  cámara o la galería) en Mis solicitudes; los pasos y estados nuevos.

**Consecuencias.** Al desplegar, lo que esté en `aprobado_jefe` queda "por
confirmar": RR.HH. lo confirma y, si ya tiene la hoja en papel, lo registra
enseguida. En producción nginx corta a 1 MB: hay que subir
`client_max_body_size` (una foto achicada pesa 300–700 KB, un PDF hasta 5 MB).
En la hoja que imprime el trabajador el saldo sale con raya mientras su saldo
siga cerrado (ADR-076). Falta: que RR.HH. pueda devolver una hoja ilegible (hoy
lo pide por la conversación y el solicitante la cambia) y enviar PDF desde la
app (pide una librería).

**Revisión con todos los empleados (2026-11-02).** Se simuló el flujo con las
43 personas con cuenta de 8081, seis solicitudes cada una (permiso, vacación,
por horas aprobado por el Gerente General, rechazo en la primera etapa,
rechazo de RR.HH. con la hoja enviada y cancelación después de confirmar). La
simulación revisó estados, bandejas, avisos, la asistencia, el saldo, la hoja
impresa y el kardex. Con eso y una revisión aparte del código se arregló:
- Un permiso registrado ya no se cancela (la web y la app no lo ofrecían,
  pero la API lo dejaba).
- Nadie ve sus propias solicitudes en su bandeja (RR.HH. y los admin las
  veían y les sumaban en el contador).
- La pestaña "Por aprobar" de la web y de la app cuenta igual que el menú:
  sin lo confirmado que espera la hoja. La web lo muestra aparte, como
  "Esperan la hoja firmada".
- Si la etapa del jefe la resolvió alguien de más arriba en la cadena, la
  hoja y el recorrido llevan su cargo (`aprobadoJefeCargo`), no el del jefe
  directo.
- La hoja que se envía no pisa una ya registrada, rechazada o cancelada (se
  guarda en una transacción). Su nombre lleva la extensión de lo que se
  guarda, y un nombre largo ya no da error.
- La hoja impresa con `?imprimir=1` espera el saldo y los días hábiles.
- El historial por fecha de aprobación trae lo confirmado sin jefe y muestra
  la confirmación de RR.HH.
- El estado dice "Esperando el visto bueno" o "Esperando a RR.HH." en lugar
  de "Esperando al jefe de área" cuando corresponde.
- Al jefe y a quien dio el visto bueno, la caja de la hoja no les ofrece lo
  que solo hace RR.HH.
- El aviso al área de un permiso sin jefe lleva el tipo que puso RR.HH.
- El kardex muestra con texto `permiso.crear_aprobado_jefe`, que viene de
  antes de cceeb95.

Y tres decisiones del usuario sobre lo que mostró la simulación:
- **Confirmar y registrar son solo de RR.HH.**, en la bandeja, el contador y
  "En curso". El rol que recibe sus avisos (`rolDeRrhh`): los admin solo si
  nadie tiene el rol RR.HH. El contador del Gerente General llegaba a 215.
  Los admin lo ven en el historial y pueden actuar desde el permiso.
- **"Permiso anulado"** (`permiso_anulado`). Cuando un permiso que ya valía
  deja de valer, se enteran quien dio el visto bueno y los que recibieron
  "Permiso aprobado". Pasa si el solicitante lo cancela después de que lo
  aprobó el jefe (o RR.HH. lo confirmó sin jefe); en ese caso también RR.HH.
  y el jefe que lo aprobó. Pasa también si RR.HH. no lo registra; en ese caso
  el jefe ya recibe `permiso_no_registrado`.
- **Corregir lo confirmado pide la hoja de nuevo.** Si RR.HH. cambia el tipo,
  las fechas o lo que dura de un permiso confirmado, se descarta la hoja
  enviada y al solicitante le llega `permiso_hoja_de_nuevo`. Si solo corrige
  el motivo, la hoja se queda.
- App 2.9.0+25.

## ADR-101 · Tesorería paga directo lo que aprobó RR.HH., con su asiento (2026-11-03)

**Contexto.** En la prueba de préstamos por la web de 8083 con la sesión ERP
(siete préstamos, pedidos por cada trabajador y aprobados por RR.HH.), el
usuario pidió: "Directamente Tesorería debería pagar. Porque RRHH ya aprobó el
pago. Entonces debería ir directo a Tesorería." Y: "no se está registrando el
asiento de pago del anticipo o el préstamo". Hasta ahora (ADR-068) contabilidad
lo aceptaba en Gastos y Presupuestos → Solicitudes de pago antes de que
Tesorería lo pagara, y el estado de cuenta anotaba el pago con el anticipo
(HR-EAD-…) y "Pagado por Tesorería (ERP)", sin el comprobante.

**Decisión.**
- Lo aprobado por RR.HH. va directo a Tesorería (Tesorería y Cajas → Pagos →
  RRHH → Anticipos y préstamos); el cambio en el ERP lo hace la sesión ERP.
  En la app, "Espera a Tesorería" desde que está en el ERP; Tesorería puede
  observarlo (RR.HH. responde, como antes) o rechazarlo (queda anulado). El
  aviso de "aceptado" ya no sale: duplicaba el de RR.HH. El recibo se imprime
  desde que está en el ERP.
- En el ERP (lo hace la sesión ERP, decidido por el usuario en su sesión): el
  anticipo que llega de Asistencia nace con finance "Aprobado" y
  `reviewed_by` "RR.HH. en Asistencia"; Tesorería puede pagarlo, observarlo
  ("Observado", con nota) o rechazarlo ("Rechazado", queda anulado). En E3,
  responder una observación lo devuelve a "Aprobado" (antes a "Por
  aprobar"): la app guarda lo que devuelve el ERP.
- El pago se anota con su asiento, de E2 `payment_detail` (`document`,
  `voucher` el CE, `date`, `amount`, `paid_from` la cuenta de la caja o el
  banco, `paid_from_label` su nombre corto ("BANCO FIE", el que ve la
  persona), `paid_from_type`, `reference_no`), en columnas propias del estado de cuenta
  (`adelanto_movimiento.comprobante`, `desde`, `referencia`; migración
  `20261103120000_pago_con_asiento`). Cada cuota descontada lleva el CT de la
  planilla (`payroll[].voucher`) y cada devolución su CE o CI
  (`returns[].voucher`). Mientras el ERP no los dé, queda el documento de pago
  (`payment`, ACC-PAY-…). Lo ya anotado se completa cuando llegan, sin tocar
  montos ni fechas, y no pierde el comprobante si el ERP deja de darlo. El
  paso "Pagado" del detalle muestra el comprobante y solo el día (el ERP no
  da la hora).
- La próxima cuota la da el ERP (`plan.next`: mes y monto; null sin saldo) y
  se guarda en `adelanto.proxima_cuota_mes` y `proxima_cuota_monto`.
- Pedido del usuario: el aviso de pago le dice a la persona desde qué caja o
  banco y con qué Nº, y la app tiene la pantalla del anticipo o préstamo
  (`/registro/adelanto/:id`): fecha, importe, caja o banco, Nº de
  transacción, comprobante, cuotas descontadas con su asiento, lo que falta y
  la próxima cuota. Los avisos del anticipo abren esa pantalla. La web
  muestra lo mismo en el detalle ("Pago" y "Próxima cuota").
- El estado de cuenta ordena por día de La Paz: el mismo día va primero el
  pago, aunque la cuota se haya mandado esa mañana.
- De la prueba: la ayuda del motivo de un anticipo o préstamo es la suya (no
  la del permiso), "Debe en total" en el detalle (lo que cuenta para el tope,
  distinto del "Debe" del préstamo), sin espacio antes de la coma en el plan
  de cuotas, el menú completo de Tesorería en los textos, y `/horas-extra/mias`
  devuelve vacío a una cuenta sin empleado (antes, 400 en cada pantalla de
  RR.HH.).
- Las pantallas de Descuentos y el sueldo decían que contabilidad arma la
  planilla; la arma y la confirma RR.HH. en el ERP (RRHH → Nómina).
- En producción va junto con el cambio del ERP: con el ERP viejo, lo que
  espera la aceptación de contabilidad se vería como "Espera a Tesorería".
- App 2.9.0+26: los mismos textos, la pantalla del anticipo, y el camino del
  anticipo es Enviada → RR.HH. → Pago → Listo.
- Revisión de la app pedida por el usuario ("¿la app también tiene los cambios
  de permiso por horas?"): pedir medio día (mañana o tarde) y unas horas, las
  listas, la bandeja, el detalle, la Agenda y los avisos ya estaban (ADR-096,
  app 2.8.0). Faltaba el día: Asistencia e Inicio no decían "Permiso de 16:00
  a 18:30" ni "Medio día de permiso por la tarde" (`permisoParcial`), y las
  marcas de salida y vuelta del permiso salían con el nombre del rol
  (`salida_permiso`). Ahora dicen "Sale con permiso" y "Vuelve del permiso",
  como la ficha de la web, y el día abierto las acomoda de a tres.

## ADR-102 · Anticipos y préstamos con carta firmada (2026-11-03)

**Contexto.** El usuario: "Al hacer una petición de préstamo y anticipo debe
hacerse con una carta. Para que quede registrado y además sea legalmente
protegido. Debe haber 2 pasos. Primero solicitamos, después de eso nos hace
descargar una hoja para firmar y esa misma hoja debemos subirla en PDF con la
firma ya del trabajador solicitante para el registro de ese préstamo. Después
RRHH lo aprueba y registra." Trajo el modelo que usa RR.HH. (Armando Ayo, 28 de
octubre): fecha y ciudad, "Señor(a): Mónica Ruiz, Jefa de Recursos Humanos",
"Ref.: Solicitud de adelanto de sueldo", la autorización voluntaria, expresa y
escrita del descuento del mes y la suma, la firma, el nombre y el C.I.

**Decisión.**
- **Dos pasos para quien lo pide:** pide (como siempre) y después descarga su
  carta, la firma y la sube en PDF o foto (`PUT /adelantos/:id/carta`, hasta
  5 MB, tabla `adelanto_carta`). Mientras no se resuelve la puede cambiar.
  **Sin carta, RR.HH. no lo aprueba** (la API lo rechaza, la bandeja lo dice y
  el botón se apaga); al aprobar "queda registrado con la carta firmada". Si se
  la dio en papel, RR.HH. la sube por él. A RR.HH. le llega "Carta firmada
  recibida" (`adelanto_carta`).
- **La carta** la arma la app (la web la imprime o la guarda en PDF; la app del
  celular la abre en el navegador con `?imprimir=carta`), como el modelo: la
  ciudad de la sucursal y la fecha del pedido, la razón social, el monto en
  números y en letras, y la cláusula del saldo en la "liquidación o finiquito,
  según corresponda". Textos del usuario (2026-11-04): el anticipo empieza "Me
  permito solicitar un anticipo sobre mi sueldo, para lo cual declaro:", dice
  "de mi sueldo del mes de NOVIEMBRE" y pide que se lo depositen "en mi cuenta
  bancaria de conocimiento de la empresa"; el préstamo empieza "El motivo de la
  presente es solicitar un préstamo personal a mi nombre. De ser aprobado,
  declaro:" y lleva, decisión del usuario, una tabla con cada cuota, su
  planilla y su monto (desde el mes del pedido; si se paga un mes después,
  empiezan en ese mes).
- **A quién va:** decisión del usuario: el anticipo, al Jefe de RRHH; el
  préstamo, a la empresa ("Señores: GEMMATEX TEXBOL S.R.L.", 2026-11-04). Para
  el anticipo, recomendación de la sesión ERP: la persona activa del ERP con el
  cargo "Jefe de RRHH"; si nadie o varios lo tienen, al cargo sin nombre, y
  RR.HH. lo ve en el detalle. Nada fijo en el código. La cuenta de RR.HH. (sin ficha) se une a su persona del ERP en
  Configuración → Usuarios (`usuario.erp_empleado`, migración
  `20261103180000_carta_adelanto`): si es esa persona, la carta usa el nombre
  de la cuenta, con tildes.
- **El C.I.** sale del ERP (`employee_number` y `custom_gx_ci_place`; la
  extensión solo si el número no la trae, como el Kardex del ERP). Si falta, la
  línea queda para escribirlo a mano. No va a los logs ni a los avisos.
- **App** (2.9.0+27, con `file_picker`, librería aprobada por el usuario):
  después de pedir abre la página del anticipo con "Descargar la carta" y
  "Subir la carta firmada" (el PDF del teléfono, o una foto); la tarjeta de
  Solicitudes dice que falta. En "Por aprobar", sin carta el botón se apaga.
- **ERP:** la sesión ERP propuso adjuntar la carta al Employee Advance
  (`integration_letter`), para que Tesorería la vea al pagar; espera la
  aprobación del usuario.

## ADR-103 · Los mismos nombres de cargo en la app y en el ERP (2026-11-05)

**Contexto.** Antes de llevar el organigrama v13 a producción, la sesión ERP
revisó el catálogo. "Asesor Comercial Digital (oficina central)" crearía allá un
cargo con el nombre cortado y "(sucursal)" saldría con paréntesis en boletas,
planilla del Ministerio y finiquito; esos paréntesis los pusimos nosotros en la
app (ADR-098). Además, el ERP de producción ya tiene publicado un organigrama con
niveles v13 (última modificación 2026-10-30) que difiere del dibujo del 29/10 en
tres títulos y un puesto. El usuario pidió que lo que cambie acá cambie también en
el ERP: "tiene que ser igual igual".

**Decisión.**
- **Cada cargo tiene un solo nombre, igual en la app y en el ERP,** sin
  equivalencias ni reglas por sede. **Manda el organigrama publicado en el ERP:**
  Jefe Comercial, Responsable de Mercado y Gestión Comercial, Gestor de Activos,
  Archivos y Servicios Generales y Encargado de Redes y SEO. Son 33 cargos: la
  sede que el ERP escribe en el título ("Cajero — LPZ") la pone la ficha.
- **Una excepción decidida por el usuario:** el Responsable de Mercado y Gestión
  Comercial reporta al Gerente General, a la par del Jefe Comercial. En el ERP
  sigue debajo del Jefe Comercial hasta que José Gutiérrez, el único que puede
  cambiar esa estructura, lo actualice.
- **Encargado de Almacén Llojeta es un cargo aparte también en el ERP:** está en
  otro nivel que Encargado de Almacén. Que el catálogo del ERP lo acepte como cargo
  propio lo ve la sesión ERP.
- **Asesor Comercial Digital no lleva visto bueno:** hoy solo hay en la oficina de
  LPZ, que no lo lleva (decisión del 2026-10-29). Si mañana hay uno en una
  sucursal, tampoco lo llevaría hasta configurarlo en Cargos.
- **Quien está en el ERP y no marca** tiene ficha igual, para ocupar su cargo en el
  organigrama (`POST /integraciones/erpnext/personas/ficha`): PIN `ERP-00045`,
  vinculada a su persona y con el horario "Sin marcas", que no tiene días, para no
  contar como falta en reportes ni planilla. Hoy son Mónica Ruiz, Emma Valdez de
  Gutiérrez y Jorge Carlos Gutiérrez. Con ese horario, sus solicitudes no tienen
  días hábiles que contar.
- **El organigrama es de la app:** el catálogo, las áreas, a quién reporta cada cargo,
  el visto bueno y los avisos no dependen del ERP, que tiene su propio organigrama y
  la app no lee. Lo único que viene del ERP es el cargo de cada persona (ADR-052): si
  ese nombre está en el catálogo, se aplica cada 15 minutos y queda con candado.
- **Orden en producción:** `aplicar-v13.py` no espera al ERP. Quien tiene en el ERP un
  cargo que sigue en el catálogo conserva ese cargo, y su jefe, hasta que cambie
  allá; llega solo en la siguiente sincronización.

## ADR-104 · La baja de una persona bloquea su cuenta de la app (2026-11-05)

**Contexto.** Dar de baja a una persona no cerraba su cuenta: Wilmer Loayza quedó
inactivo el 03/11 y su cuenta seguía abierta. El usuario: "cuando este de baja
podamos bloquear tambien al usuario de la app".

**Decisión.**
- **Al pasar a inactiva,** desde la web o por la baja que trae el ERP, su cuenta se
  cierra junto con sus sesiones (`cerrarCuentaDeBaja`), queda en la auditoría y la
  web lo dice al guardar. El último administrador activo no se cierra.
- **Al reactivarla,** la cuenta sigue cerrada y se abre a mano en Usuarios: no se
  sabe si estaba cerrada por la baja o por otra razón.

## ADR-105 · Marcar afuera pide un comentario (2026-11-06)

**Contexto.** Quien revisa veía la foto y el mapa, pero no qué hacía la persona en ese
lugar. El usuario: "cuando mandan foto que pongan un comentario, de donde esta o que
esta haciendo en el lugar", y pidió mejorar el diseño de esa parte de la app.

**Decisión.**
- **Obligatorio en la app (2.10):** sin ubicación, foto y comentario (de 3 a 300
  caracteres) no se activa el botón. Se guarda en `marca_movil.comentario`.
- **Quién lo ve:** la persona y quien la revisa. En la web sale en la bandeja de Marcas
  de afuera, en la ventana de la marca y en la ficha de la persona. No se borra a los 90
  días con la foto. Desde ADR-107 también va al ERP, en el control diario.
- **En la API es opcional por ahora.** La app no tiene actualización forzosa, y exigirlo
  dejaría sin marcar a quien sigue con una versión anterior: el día puede quedar como
  falta. Si viene, se valida. Cuando todos tengan la 2.10, se vuelve obligatorio
  quitando `.optional()` en `marcarSchema`.
- **La hoja de marcar:** arriba, sobre azul, lo que toca marcar, la hora en vivo y las
  marcas de hoy; debajo, tres pasos con su visto (ubicación, foto y comentario), y el
  botón siempre a la vista con lo que falta. Se quitó el dibujo que parecía un mapa y
  no lo era.
- **Los términos no cambian de versión:** el comentario lo escribe la persona y la hoja
  dice que lo ve su jefe. Subir la versión haría aceptarlos otra vez a todos.

## ADR-106 · El saldo de vacaciones: lo activo, lo prestado y las duodécimas por separado (2026-11-06)

**Contexto.** El saldo en grande sumaba los días de los años cumplidos y las
duodécimas del año en curso (ADR-060), y esas duodécimas no están activas: el
derecho nace al cumplir cada año. El usuario, "para fines legales": "Ese saldo con
duodecimas debemos diferenciar. De el primer anio y de el segundo. Por la mismo que
se hace en el erp con prestamo o anticipo de vacaciones". Su regla: los días se
activan al cumplir cada año, y lo que se pida antes es un préstamo que se descuenta
al activarse el siguiente. También aprobó que el trabajador vea sus días activos.

**Decisión.**
- **La cuenta es la del ERP**, con el ejemplo que el usuario aprobó allá y confirmó acá
  el 07/11 ("1. Si"). Con 2 años (30 días activos):

  | | Tomó 20 | Tomó 32 |
  |---|---|---|
  | **Días activos** (lo ganado en las gestiones cumplidas, con los ajustes a favor) | 30 | 30 |
  | **Gozados** | 20 | 32 |
  | **Total días** (`totalDias`: lo que queda de los activos, nunca negativo) | 10 | 0 |
  | **Prestados o anticipo** (`adelanto`) | 0 | 2 |
  | **Saldo** (`saldo`: Total días − Prestados, puede ser negativo) | 10 | −2 |

  Aparte van **Duodécimas del año en curso (no activas)** (`proporcionalEnCurso`) y
  **Activación de vacaciones** (la fecha y los días que se activan).
- **El número principal es el saldo**, en rojo si es negativo, en la web y en la app.
  Al lado van Total días y Prestados o anticipo, y donde hay lugar, Días activos y
  Gozados.
- **La suma con duodécimas** (`saldoConDuodecimas`) queda para el kardex y el acta, que
  dicen cada parte por separado: Total días, menos lo prestado, y las duodécimas. En el
  detalle de RR.HH. va como dato chico.
- **Permiso nuevo `vacaciones.activos`:** de fábrica lo tienen todos y se quita por rol
  o por persona, sin desplegar. Con él, cada uno ve su saldo, Total días, lo prestado y
  la activación, sin duodécimas ni libro. `vacaciones.saldo` sigue siendo para las
  duodécimas y el libro, de fábrica solo RR.HH. y el admin. ADR-076 cerró el saldo
  porque no estaba regularizado: lo que siga sin regularizar, el trabajador lo verá.
- **El préstamo y el cuarto período los autoriza RR.HH. al confirmar** (decisión del
  usuario del 07/11: "con nuestro flujo actual"). No hay un paso nuevo: RR.HH. ya
  confirma lo que aprueba el jefe, y el saldo recién se descuenta al registrar. En la
  solicitud, "Si la confirmas" y la ventana de Confirmar dicen cuántos días serían
  prestados o que es el período 4 de la gestión; el aviso al pedir dice que RR.HH. lo
  autoriza al confirmar. Si no lo autoriza, lo rechaza, como cualquier solicitud.
- **No cambia** el cálculo, lo que valida la solicitud, lo que se manda al ERP ni el
  finiquito. Las apps anteriores siguen diciendo "El saldo lo informa RR.HH.".

## ADR-107 · Control diario al ERP, compensación y marcas fuera del horario (2026-11-07)

**Contexto.** La sesión ERP armó RR.HH. → Asistencia → Control diario (contrato E8,
`docs/ASISTENCIA_DIARIA.md` en el repo del ERP): el día de cada persona con todas sus
marcas, tal como lo calcula la app. El usuario, el 07/11: que empiece en 8083; que la
compensación pueda ser "de medio dia e incluso de horas"; que el comentario de cada
marca vaya ("Si, que vaya"). Y pidió: "cuando se marque horas fuera de la oficina y
fuera de el horario laboral se muestre y que se decida para contar si es hora extra o
no. Esto solo lo decide RRHH pero no se entera el trabajador. El solo marca pero se le
notifica ya tomada la decisión eso sera a final de mes si esa marca valdra o no."

**Decisión.**
- **Control diario (E8):** casilla propia en Configuración → Integraciones, sección 4,
  apagada de fábrica. Cada 10 minutos el motor calcula los días de las fichas
  vinculadas y activas, desde el primer día del mes anterior hasta ayer, y manda lo
  nuevo o lo que cambió, en tandas de 200 (`erp_dia` guarda la huella de lo mandado).
  Van todos los días, también descanso, feriado y permiso; lo que ya no va sale en
  `removed`. Cada marca lleva su momento, lo que esperaba el horario, la sucursal y el
  equipo (o "Fuera de la oficina" y el celular), la ubicación, las alertas, el
  comentario (ADR-105) y la revisión; la rechazada va solo para mostrarse. No van la
  foto, la IP ni el navegador. `verify` va vacío: la app solo guarda el código del
  equipo. Si la persona tiene dos fichas, va una sola fila con las marcas de las dos.
  La Attendance de la fase 3, los descuentos y la planilla no cambian.
- **Compensación:** un tipo de permiso nuevo (`compensacion`) que solo pone RR.HH., al
  registrar por otra persona o al calificar un permiso. Es por un buen trabajo y se paga
  normal: no descuenta sueldo ni vacaciones. Puede ser de día entero, medio día o por
  horas, con lo de ADR-096. Al ERP va como licencia "Permiso con goce" (la descripción
  empieza con "Compensación:") y en el control diario con `compensation: true` y, si es
  de medio día o por horas, el tramo en `partial_leave`.
- **Marcas del celular fuera del horario:** las que caen antes de la entrada o después
  de la salida por más del mínimo de las reglas de horas extra (30 minutos de fábrica),
  o en un día sin turno, feriado o con permiso. Se ven en Marcas de afuera → "Fuera del
  horario", por mes, con lo que se podría contar según las reglas. RR.HH. decide por
  día: "Cuentan" (horas extra aprobadas, origen `fuera_horario`, que van a la planilla
  con lo demás) o "No cuentan" (rechazadas). La marca sigue valiendo para la asistencia
  en los dos casos.
- **El trabajador no se entera hasta fin de mes:** no ve esas decisiones en su lista,
  ni en el detalle, ni en los días para pedir; esos días no los puede pedir ("las
  revisa RR.HH."). Cuando el mes terminó, de 08:00 a 20:00, le llega un solo aviso por
  mes (`horas_fuera_horario`) con cuántas horas cuentan y cuántos días no. Lo decidido
  después sobre un mes cerrado se avisa en la hora siguiente. Hasta el aviso, RR.HH.
  puede cambiar la decisión; después, no.
- **Lo que la persona pidió por su cuenta** antes de esto sigue en la bandeja de horas
  extra y no aparece en "Fuera del horario".
- **Arreglo de paso:** con "Solo después de la salida" apagado, las horas de más de un
  día se calculaban llamándose a sí mismas sin fin; ahora usan `extrasHoras`.

## ADR-108 · El mapa al lado de la marca del celular (2026-11-09)

**Contexto.** Para revisar una marca del celular, quien la aprueba veía las fotos, la
hora y el comentario, pero el lugar solo con el enlace "Ver en Google Maps", que abre
otra pestaña. El usuario pidió "ver el mapa a lado de la ficha, algo más fácil de ver".

**Decisión.**
- **El mapa va dentro de la página, al lado de la ficha de la marca:** a la izquierda
  las fotos, la hora, el comentario y las alertas; a la derecha el mapa, del mismo alto,
  con la precisión y "Abrir en Google Maps" debajo. En pantallas angostas, el mapa
  queda abajo. Así se ve en la bandeja de Marcas de afuera y en la ventana de la marca,
  que se abre desde la ficha de la persona, Últimas marcaciones, las marcas del día y
  Mi asistencia. En la ficha de la persona, "Ver en el mapa" abre esa ventana.
- **Es el mapa para insertar de Google** (`output=embed`), sin clave de API y sin
  librerías nuevas, con el mismo Google Maps del enlace. El navegador de quien revisa le
  pide el mapa a Google con las coordenadas, igual que al tocar el enlace. Se carga
  cuando la tarjeta llega a la pantalla, y sin enviar la dirección de nuestra página.
- **La app no cambia:** en la app nueva no se revisan marcas; se revisan en la web.

## ADR-109 · Las solicitudes en la app: quién sigue, el recorrido y los documentos (2026-11-11)

**Contexto.** El usuario, sobre la parte de permisos y solicitudes de la app: "es muy cerrado
y no muestra los detalles ni quien debe aceptar ni nada. Si esta muy muy limitado. Piden y no
saben que mas hacer. Seria bueno que puedan descargar los documentos tambien". En la app, la
tarjeta de un permiso propio tenía pasos sin nombres y no se podía abrir; la hoja y la carta
se abrían en el navegador, que no tiene la sesión de la app y pedía entrar de nuevo. Eligió
"PDF directo" (con pdfmake en la API) y hacerlo sin maqueta.

**Decisión.**
- **Lo que sigue, con nombres:** la API dice en cada permiso propio (`GET /permisos/mios` y
  `GET /permisos/:id`) a quién le toca y qué falta, en palabras para quien lo pidió: "Espera
  la aprobación de María López (Jefe de Comercial)", "Falta que RR.HH. (Mónica Ruiz) la
  confirme", "Te toca a ti: descarga la hoja, fírmala, hazla firmar por … y envía una foto
  clara o el PDF". Va en la tarjeta de la lista, con los botones de lo que le toca.
- **El recorrido en un solo lugar:** la lógica de la página del permiso de la web (los
  escalones, el cuadro de trámite y las firmas) pasa a `libs/domain/src/documentos`. La API
  la usa para `recorrido`, `siguiente` y la hoja en PDF; la web sigue con la suya por ahora.
- **La página de cada solicitud propia** (`/registro/permiso/:id`): lo que pidió, "Ahora", el
  recorrido con quién y cuándo, los documentos, los mensajes con quienes la aprueban (también
  para escribirles) y cancelar. Al enviar una solicitud nueva, la app abre esa página con
  "Tu solicitud se envió". La página del anticipo o préstamo suma "Ahora" y sus documentos.
- **Los documentos en PDF:** la hoja RR.HH.-F-01 y la carta del anticipo o préstamo (ADR-102)
  se arman en la API con pdfmake 0.3.12 (librería aprobada el 11/11), con las fuentes
  estándar del PDF y el logo dentro del código: dicen lo mismo que lo que imprime la web.
  Lo firmado que se subió (foto o PDF) también se descarga.
- **La descarga, sin volver a entrar:** la app pide `POST /hojas/enlace` con su sesión (ahí
  se revisa que lo pueda ver y se arma el archivo) y el navegador baja
  `GET /hojas/descarga/:token`, sin sesión, durante 5 minutos. Los enlaces viven en la
  memoria de la API (un solo proceso). La web puede bajarlos directo con
  `GET /hojas/archivo/:documento/:id`.
- **La hoja firmada también en PDF** desde la app, como en la web.
- Va en la app 2.11.0+29. Las apps anteriores siguen como estaban: los campos nuevos de la
  API no les cambian nada.

## ADR-110 · Mostrar o no las vacaciones a cada persona (2026-11-11)

**Contexto.** Con la app 2.11 en producción, el usuario vio que los trabajadores ven sus
vacaciones y el saldo. Revisó los números (son el saldo actual, así que pueden seguir
viéndolo), pero pidió poder decidir desde Configuración si se muestran o no. El saldo ya se
podía quitar con `vacaciones.activos` (ADR-106), pero la tarjeta seguía: "El saldo lo
informa RR.HH." con lo gozado y lo en trámite.

**Decisión.**
- Un permiso nuevo, **`vacaciones.ver` — "Ver mis vacaciones"**, en el grupo Personal de
  Configuración → Permisos. De fábrica lo tienen todos (nada cambia hasta que alguien lo
  apague); se quita por rol o por persona, como los demás.
- **Apagado no va nada:** `GET /vacaciones/mias` responde `{ vinculado: false, visible: false }`,
  `GET /vacaciones/:empleadoId` de uno mismo da 403, y la previa y la hoja del permiso van
  sin números aunque tenga `vacaciones.activos` o `vacaciones.saldo`. RR.HH. (con
  `vacaciones.gestionar`) sigue viendo todo, el suyo incluido.
- **Las vacaciones se siguen pidiendo:** el tipo "Vacaciones" de la nueva solicitud queda, con
  "el saldo lo informa RR.HH.".
- **Dónde se esconde:** en la web, la tarjeta "Mis vacaciones" del Inicio, la de Solicitudes,
  la pestaña Vacaciones junto a Solicitudes (y su página dice "Tus vacaciones las informa
  RR.HH."), y el saldo y lo tomado en Mi perfil (queda cuántas solicitudes esperan). En la
  app, la tarjeta del Inicio, la de Mi perfil y la caja verde de Solicitudes (queda el botón
  "Nueva solicitud").
- **Mientras llega la app nueva:** el `vinculado: false` hace que la app 2.11 esconda la
  tarjeta del Inicio; en Mi perfil y en Solicitudes muestra "0 días gozados" y "el saldo lo
  informa RR.HH." hasta la 2.12, que mira `visible` y, mientras carga, el permiso de la sesión.

## ADR-111 · El día de sanción vale el haber básico ÷ 30 (2026-11-11)

**Contexto.** Los descuentos por atrasos (DEATR) e inasistencias (DEINA) se calculaban con el
`day_value` de la boleta del ERP: (básico + bono de antigüedad) ÷ 30 (ADR-068). El ERP ya
descuenta los memorándums (DESAN) y las omisiones (DEOMI) con el básico solo. El usuario
decidió el 11/11 (por la sesión del ERP) que la app haga lo mismo.

**Decisión.**
- Cada día de sanción vale el **haber básico ÷ 30, sin el bono de antigüedad**. El básico sale
  de `integration_day_values` (campo `basic`; el ERP no cambia nada); un ERP sin ese método
  usa el básico de la ficha.
- **Igual al centavo que el ERP** (`rrhh/payroll/sanctions.py`): monto = básico × días ÷ 30,
  redondeado solo al final, con el medio centavo para arriba. Con un básico de 2.750 y 2
  días: 183,33 (redondear antes el día daría 91,67 × 2 = 183,34). `montoPorDias` cuenta en
  centavos para no perder el medio centavo; `montoPorValorDia` queda sin uso.
- Lo ya mandado no se vuelve a mandar: "Mandar" compara los días, no el monto. Lo que se
  mande desde ahora va con el valor nuevo.
- Reemplaza el punto "El valor del día como la boleta" del ADR-068.

## ADR-112 · Los descuentos se acuerdan en el ERP antes de la planilla (2026-11-11)

**Contexto.** Después de la prueba de los descuentos de octubre, el usuario decidió (con la
sesión del ERP, que lo pasó el 11/11) que todo descuento se pueda negociar antes de la
planilla: cambiarlo por horas extra (1 hora de descuento por 1 hora extra), por días de
vacación, recuperar el tiempo, condonarlo con autorización de Gerencia o descontarlo en
cuotas. Se negocia en el ERP (Nómina → Descuentos del mes), con un acta firmada.

**Decisión.**
- **La app manda atrasos e inasistencias como propuesta**, no como Salario Adicional:
  `rrhh.payroll.api.integration_penalties(year, month, penalties)` (el ERP lo llama su
  contrato E8; para la app, el E8 sigue siendo el control diario del ADR-107). Por persona:
  `late_days`, `late_minutes`, `absence_days` (los finales, con el ajuste de RR.HH.), las
  líneas por día (`late: {date, minutes}`, `absences: {date, days, kind, minutes?}` con
  "Falta injustificada", "Más de 30 minutos tarde" o "Media jornada sin marcas") y, si RR.HH.
  ajustó, `adjustment: {days: finales − calculados, reason}`, solo informativo. Sin montos:
  el ERP calcula con el haber básico ÷ 30 (ADR-111) y crea el Additional Salary según el
  acuerdo. Cada envío reemplaza el mes de la persona; lo igual no se vuelve a mandar
  (`huella` "E8:…" en `descuento_mes`). Responde `ok`, `boleta_confirmada` o `sin_estructura`.
- **Qué ERP acuerda:** al empezar "Mandar", la app manda `penalties = {}` (el ERP no hace
  nada). Solo "no tiene el método" vuelve al Salario Adicional de antes; un error de red o de
  permiso corta, porque volver a lo de antes con un ERP que ya acuerda cobraría dos veces.
- **Transición:** lo que la app ya mandó como DEATR/DEINA de ese mes se anula primero (solo
  con la boleta sin confirmar); si no se puede anular, no se manda la propuesta.
- **Las omisiones de registro no las manda la app:** RR.HH. las regulariza en el ERP una por
  una (ya era así). Adelantos, préstamos, horas extra (E6), horas sin goce (E7) y licencias
  sin goce siguen igual; las horas extra cambiadas por descuentos ya no las paga el ERP.
- **Vacaciones cambiadas:** cada 10 minutos la app lee
  `integration_vacation_exchanges()` y cada acuerdo "Vigente" queda en el libro como ajuste
  `canje_descuento` que resta, con el acuerdo como `referencia` y sin autor (lo puso la app).
  Si cambia de estado o desaparece, se quita; RR.HH. no lo puede deshacer a mano. Como es un
  ajuste, también baja la asignación "Vacación" que la app manda al ERP (el finiquito y la
  boleta del ERP leen ese saldo; RRHH → Vacaciones → Saldos del ERP lo cuenta aparte).
- **En la pantalla:** lo mandado dice "para acordar en el ERP", y el aviso de "sanciones
  fuera de la boleta" no salta por lo acordado (puede quedar en cero a propósito).
- **Despliegue:** primero el ERP y después la app (doc 23, fase 10).


## ADR-113 · La app avisa que hay una versión nueva y la instala con un toque (2026-11-12)

**Contexto.** La app del Android se reparte por APK desde `/app` (ADR-083), sin Play
Store. Cada versión nueva se anunciaba en la web y cada persona tenía que entrar, bajarla e
instalarla; muchas se quedaban con la vieja. El usuario pidió que la app avise cuando hay
una versión nueva, porque no veía cómo actualizar automáticamente.

**Decisión.**
- **La app lee `descargas/app.json`** (el mismo de la página `/app`, sin sesión) al entrar
  y, si pasaron 4 horas, al volver a ella. Es más nueva si su `version` es mayor, o la
  misma con un `build` mayor (campo nuevo de app.json, el número después del `+`).
- **Avisa así:** la hoja "Versión nueva" sale sola una vez por versión, con lo que trae
  (`novedades`); después quedan la tarjeta del Inicio y "hay una nueva" en Configuración →
  Versión. Con `minima` en app.json, quien tenga una más vieja ve la hoja siempre y sin
  poder cerrarla.
- **Actualizar con un toque:** la app baja el APK a su caché (con avance; si se cortó, lo
  baja de nuevo) y abre el instalador de Android por un `FileProvider` propio
  (`MainActivity.kt`, permiso `REQUEST_INSTALL_PACKAGES`). La persona toca Instalar; la
  primera vez Android le pide permitir esta fuente. Sin librerías nuevas: Dio para bajar y
  un canal nativo de 40 líneas.
- **No es silencioso:** sin Play Store (o un sistema de gestión de celulares), Android
  siempre pide que la persona confirme la instalación. Se descartó instalar sin preguntar.
- **iPhone (`/movil`)** no avisa: es la web instalable y toma la versión nueva al
  volver a abrirla.
- **Quien tenga la 2.11 o anterior** no tiene el aviso: instala la 2.12 a mano una vez
  (anuncio) y desde ahí avisa sola. Guía: docs/32.

## ADR-114 · El aviso de un permiso dice cuándo falta (2026-11-12)

**Contexto.** El aviso que le llega al jefe decía solo "Ana Pérez pide Permiso.": había que
abrir la app para saber qué días o qué horas.

**Decisión.**
- Los avisos de un permiso que alguien pide (`permiso_pendiente`, `permiso_visto_bueno`,
  `permiso_sin_visto_bueno`, `permiso_en_curso`, `permiso_pendiente_rrhh`) y el de
  aprobado para el área (`permiso_aviso`) llevan las fechas y lo que dura: los días
  hábiles, medio día (mañana o tarde) o de qué hora a qué hora. Ejemplos: "Ana Pérez pide
  Vacaciones: 3 días hábiles, del martes 17/11 al jueves 19/11.", "…: el viernes 13/11 en la
  mañana, medio día.", "…: el viernes 13/11 de 08:30 a 10:30, 2 horas."
- Los días con su nombre entero. Los días hábiles salen de la misma cuenta que la lista de
  solicitudes (`habilesDe`); las horas, de los minutos del horario que cubre el permiso ("1 h 50 min de su horario" si
  no cubre todo el rango, p. ej. porque entra a las 08:40).
- **El motivo no va:** el aviso se lee con el celular bloqueado y puede ser de salud.
- El texto es el mismo en el push (`textos-aviso.ts`), la campana de la web (`avisos.ts`)
  y la de la app (`notificaciones_sheet.dart`). El push cambia apenas se despliega la API,
  para todas las versiones de la app; la campana de la app, desde la 2.12.

## ADR-115 · Sin entrada marcada, la primera marca del día es la entrada (2026-11-15)

**Contexto.** En Satélite "no marcaba tarde algunas fechas". El motor deja cada marca en el
evento más cercano del horario (docs/04 § 3), sin regla de primera marca: quien llega cerca
o después del almuerzo caía en la salida o el regreso del descanso, y el día quedaba con la
entrada vacía, 0 minutos de atraso y "para revisar". Pasa en toda sucursal. En dev, con las
marcas de Satélite de octubre: Sibylle el 06/10 (12:37) y el 21/10 (14:33), Yovaldo el
29/10 (13:10).

**Decisión.**
- **Motor v3** (`asignarMarcas`, `libs/domain/src/motor/jornada.ts`): después del reparto
  de siempre, si la entrada de la jornada quedó sin marca, la primera marca del día es la
  entrada, por tarde que sea, y las demás se reparten de nuevo entre los eventos que
  quedan. El día deja de ir "para revisar" y lleva `entradaTardia`.
- **No aplica** si esa primera marca es de la hora de salida de la jornada o posterior:
  eso es una salida con la entrada sin marcar, y sigue "para revisar". Tampoco si la
  entrada ya tenía su marca, ni a quien llega antes de hora.
- **Con el reglamento:** una entrada pasados los 30 minutos es media jornada de
  inasistencia (ADR-061), así que esos días pasan de "revisar" a media jornada. RR.HH.
  los ajusta en Descuentos si era una marca olvidada y no una llegada tarde.
- **Rige desde una fecha por empresa** (tabla `ajuste`, clave `motor`,
  `entradaTardiaDesde`): los días anteriores se calculan como antes, para no cambiar meses
  que ya se mandaron a la planilla. Sin la fecha, apagado. En dev, desde el 2026-11-15
  ("desde ahora, para pruebas"); la de producción se decide al desplegar.

## ADR-116 · Los ajustes de asistencia se configuran en el ERP (2026-11-15)

**Contexto.** RR.HH. quiere un solo lugar para decidir cómo se maneja la asistencia. Hasta
ahora los horarios se cargaban en la app y el ERP escribía en ella por su API.

**Decisión** (acordada con el ERP; primero solo en dev):
- **El ERP es el dueño** de los horarios, a quién le toca cada uno (por persona, cargo,
  unidad o empresa), el banco de horas, el personal de confianza, la tolerancia, los
  feriados y las reglas de descuento. **El ERP ya no escribe en la app:** la app le
  pregunta cada 5 minutos (y con "Traer ahora") a
  `rrhh.attendance_schedules.integration_settings?known_version=`, y si hay una versión
  nueva guarda una **copia** (tabla `ajuste`, `integracion.erpnext.ajustes.copia`) y le
  avisa al ERP que la aplicó (`integration_settings_applied`). Con el ERP caído se sigue
  calculando con la copia.
- **Todo lleva fecha**, porque el cálculo es al vuelo: los tramos de horario de cada
  persona son inmutables (el ERP cierra el vigente y abre otro), un horario publicado no
  cambia de contenido (editarlo crea otro), y la tolerancia, las reglas y el personal de
  confianza rigen desde su fecha. **Desde el primer tramo que el ERP le da a una persona,
  manda el ERP sobre toda la cadena de la app** (propio, biométrico habitual, sucursal,
  empresa); los días anteriores siguen con la cadena, así lo ya calculado no cambia.
- **Banco de horas:** cambia las horas de los días pactados que se trabajan; no convierte
  un descanso en día de trabajo. Uno anulado no cambia nada.
- **Personal de confianza:** en sus tramos no hay atraso, salida temprana, horas
  faltantes, falta, "para revisar" ni propuesta de descuento; sus marcas y sus horas se
  siguen viendo. A la asistencia del ERP no se le manda falta.
- **Feriados por unidad** (El Alto y La Paz no tienen los mismos): el día de cada persona,
  sus días hábiles y sus descuentos usan los de toda la empresa y los de su unidad. La
  agenda y el calendario de vacaciones colectivas los muestran con la unidad en el nombre;
  el recargo de horas extra y las listas de feriados que van al ERP usan solo los de toda
  la empresa.
- **Reglas de descuento:** rige una por mes, la vigente al último día del mes (la escala
  es por minutos del mes). La escala por omisión de marca y la de reincidencia que manda
  el ERP se guardan sin aplicar: son sanciones nuevas, las decide el usuario.
- **Una respuesta mal formada se rechaza entera** (una hora mal escrita, un tramo que
  apunta a un horario que no vino): la app sigue con la copia anterior y se lo dice al ERP.
- **En la app:** casilla "Tomar los ajustes de asistencia del ERP" en Configuración →
  Integraciones (apagada de fábrica: sin ella nada cambia). Prendida, Turnos y horarios,
  Feriados, Tolerancias y la pestaña Horario de cada persona muestran lo del ERP de solo
  lectura, y la API rechaza editarlos (409).
- **Sin migración:** la copia va en `ajuste` como JSON ya validado
  (`libs/domain/src/integraciones/erp-ajustes.ts`); las tablas de horarios de la app
  quedan como estaban, para las fechas anteriores y para volver atrás apagando la casilla.

## ADR-117 · Las reglas de las solicitudes y los documentos también vienen del ERP (2026-11-16)

**Contexto.** Con los ajustes de asistencia ya en el ERP (ADR-116), el usuario pidió que
"los documentos y las reglas también se obtengan del ERP": un solo lugar para RR.HH. El
ERP ya tenía la biblioteca de documentos (sin audiencia) y parte de las reglas de
vacaciones; las de anticipos, préstamos y horas extra solo estaban en la app.

**Decisión** (acordada con el ERP; primero solo en dev):
- **Viajan en la misma consulta** de ADR-116 (`integration_settings`, misma `version`,
  mismo acuse y la misma casilla "Tomar los ajustes de asistencia del ERP"), con tres
  partes nuevas y **opcionales**: `request_rules`, `documents` y `employees[].area`. Un
  ERP que no las manda deja todo como estaba: cada juego de reglas y la biblioteca siguen
  en la app hasta que el ERP mande el suyo.
- **Reglas de las solicitudes** (`request_rules`): `vacation`, `advance_and_loan` y
  `overtime`, cada una una lista de versiones con `from` (null = desde siempre) y los
  mismos nombres de campo de la app. Rige la versión del día; una programada con fecha
  futura entra recién ese día, y antes del primer `from` con fecha rigen las de la app.
  - **Vacaciones:** las cinco reglas de la app (día hábil, adelanto, aviso por gestiones,
    cruce de tramo y **días de anticipación, editable en el ERP y con valor inicial 3**,
    como decidió el usuario; el ERP tenía 15). La escala 15/20/30 no viaja: es fija en los
    dos lados. Lo que el ERP manda y la app todavía no aplica (`fraccionMinimaDias`,
    `mediosDias`, `porHoras`) se guarda como "sin aplicar".
  - **Anticipos y préstamos:** las reglas de ADR-074. Los bloqueados llegan con el id del
    empleado en el ERP y la app los pasa a su ficha por el vínculo. El ERP limita el
    préstamo a 12 cuotas y el anticipo a una.
  - **Horas extra:** "planilla fija, solicitud configurable" (decisión del usuario). El
    valor hora (30 días, 8 horas) y el recargo de la hora extra salen de las constantes de
    la planilla del ERP y no se editan; el recargo de descanso, el tope por día, el mínimo,
    el redondeo, el plazo y la autorización del jefe se configuran en el ERP con vigencia.
    **Una hora extra se calcula con las reglas del día en que se trabajó**, no con las del
    día del pedido. `max_month_hours` (200): la planilla rechaza a quien pase de ahí, así
    que "Mandar a la planilla" lo frena antes, con el motivo, y manda a los demás.
- **Documentos** (`documents`): la lista de los que RR.HH. marcó "Publicar en la app" en
  el ERP, con categoría (se suman Reglamento y Procedimiento), versión, orden y audiencia
  por rol, cargo, unidad y área (se combinan con Y; vacío = toda la empresa). **El PDF no
  viaja en la lista:** la app lo pide aparte
  (`rrhh.company_documents.integration_file?id=`), solo cuando cambia su sha256, lo
  guarda en `documento` y lo sirve ella a la web y al celular, aunque el ERP no responda.
  - Rechaza lo que no sea PDF, pase de 10 MB o no coincida con el sha256: conserva el
    archivo anterior, lo muestra como pendiente y reintenta en cada consulta.
  - Lo que deja de venir o llega `archived` deja de mostrarse; no se borra.
  - Un rol desconocido en la audiencia rechaza la versión entera, y un área que la app no
    conoce deja el documento sin nadie por área: nunca se abre a más gente por un dato
    que no se entendió.
  - Con la biblioteca en el ERP se muestran solo sus documentos; los subidos en la app
    quedan guardados, sin mostrarse (en producción no había ninguno).
- **En la app:** con un juego de reglas o los documentos viniendo del ERP, la API rechaza
  editarlos (409) y las pantallas quedan de solo lectura: Vacaciones → Reglas,
  Configuración → Préstamos y anticipos, Configuración → Horas extra y Configuración →
  Documentos. Integraciones dice qué juegos ya vienen del ERP y qué documentos quedaron
  sin copiar. En la app del celular, la pantalla de reglas de préstamos y anticipos
  también queda de solo lectura.
- **Cada versión aplicada queda en Auditoría** (acción `integracion.ajustes_erp`, como
  "Sistema"): de qué versión a cuál se pasó y qué traía.
- **Queda en la app** lo que es de su funcionamiento: permisos de acceso, avisos, agenda
  y las reglas de la marca desde el celular. Los 15 tipos de permiso del ERP no viajan
  por ahora (decisión del usuario).
- **Con migración** (`20261116120000_documentos_del_erp`): dos categorías nuevas y, en
  `documento`, `erp_id`, `erp_sha256`, `codigo`, `version`, `emitido`, `para_unidades` y
  `creado_por_id` opcional. Las reglas no necesitan tablas: van en la copia de `ajuste`.
- **Para volver atrás:** apagar la casilla devuelve reglas y biblioteca a la app sin
  perder nada; el código anterior a este cambio es la etiqueta
  `antes-reglas-y-documentos-erp` (4d1ca63).

## ADR-118 · El ERP lee la app con una llave de solo lectura (2026-11-16)

**Contexto.** El ERP consulta la app para su Control diario, sus reportes, las solicitudes
y la planilla. Lo hacía entrando como una persona: correo y contraseña en
`POST /auth/login` y después la cookie de sesión. Para ver los permisos y las vacaciones
de todos, esa cuenta necesitaba permisos que también dejan aprobar y corregir: era "de
consulta" por acuerdo, no porque la app lo impidiera. El usuario pidió una cuenta de
integración "de diferente forma": segura, que no toque lo que no hace falta y con cada
pedido autenticado, como la llave de ERPNext.

**Decisión.** La app tiene **llaves de integración**. Una llave no es una cuenta.

- **Viaja en cada pedido,** igual que la del ERP: `Authorization: token <clave>:<secreto>`.
  No hay login, cookie ni sesión que robar o que venza a mitad de un trabajo.
- **Solo abre `/api/v1/integracion/…`,** un grupo de rutas aparte que tiene solo `GET`.
  El resto de la API pide sesión y no acepta llaves; `/integracion` pide llave y no
  acepta sesiones. Una llave no entra a la web ni a la app del celular. Hoy cualquier
  método que no sea `GET` responde 404 porque la ruta no existe; y si algún día alguien
  agrega ahí una ruta que escriba, la guarda la frena con 405.
- **Alcances.** Cada llave lleva la lista de lo que puede leer; lo demás responde 403. Una
  ruta sin alcance declarado no abre con ninguna llave.

  | Alcance | Rutas |
  |---|---|
  | `asistencia` | `reportes?desde&hasta[&empleadoId]` (93 días como mucho) |
  | `personal` | `empleados[?inactivos=1]` |
  | `permisos` | `permisos/historial` |
  | `adelantos` | `adelantos` |
  | `vacaciones` | `vacaciones`, `vacaciones/previa` |
  | `marcas_celular` | `marcas-fuera/:id`, `marcas-fuera/:id/foto` |
  | `horarios` | `horarios/semanales`, `config/feriados` |
  | cualquiera | `estado`: el nombre de la llave y sus alcances, sin datos de nadie |

- **Solo viaja lo que el ERP usa.** Las respuestas son las de la web pasadas por una
  forma (`recortar`) con los campos que el ERP lee, según la lista que dio su sesión el
  2026-11-16. Un campo nuevo en la app no sale por la integración hasta que se agregue a
  la forma. De la ficha de una persona no sale nada: `empleados` da id, PIN, nombre, si
  está activa y el alias de su biométrico. No salen fotos de perfil, correos de quien
  aprueba, el tope de anticipos (sale del sueldo) ni la fecha de ingreso.
- **`erpEmpleado` en cada fila** (`HR-EMP-…`, del vínculo): el ERP empareja por su propio
  código y deja de adivinar por PIN, correo o nombre.
- **El secreto** son 32 bytes al azar (256 bits). Se muestra **una sola vez**, al crear la
  llave; en la base queda su sha256. Si se pierde, se revoca la llave y se crea otra.
- **Sin bloqueo por intentos fallidos,** a propósito: un secreto de 256 bits no se
  adivina, y bloquear por clave dejaría que cualquiera que la conozca corte la
  integración (detrás del proxy todas las IP llegan iguales). Cada rechazo queda en el log
  sin el secreto, y la cabecera `Authorization` ya se tachaba en los logs.
- **Límite:** 300 pedidos por minuto por llave; pasado eso, 429 con `Retry-After`. Una
  acción del ERP hace hasta unos 45.
- **Administración:** Configuración → Integraciones → "Llaves para que el ERP lea la
  app", con el permiso `integraciones.gestionar`: crear (nombre, alcances, vigencia
  opcional), cambiar lo que lee y revocar. La pantalla muestra el último uso y la
  cantidad de pedidos. Crear, cambiar y revocar quedan en Auditoría
  (`integracion.llave_crear`, `integracion.llave_alcances`, `integracion.llave_revocar`).
- **Los servicios piden un usuario** para saber hasta dónde ve quien consulta. Para la
  llave se arma un lector sin ficha (id 0) con el único permiso de lectura que esa
  consulta necesita, y solo se le pasa a métodos que leen.
- **El login con correo y contraseña sigue igual:** el ERP de cada entorno pasa a la
  llave cuando esté listo, y después se da de baja su cuenta de consulta.
- **Con migración** (`20261116160000_llave_integracion`): la tabla `llave_integracion`.
- **Cómo levantarla y probarla en desarrollo:**
  [`34_GUIA_LLAVE_DE_INTEGRACION.md`](34_GUIA_LLAVE_DE_INTEGRACION.md) y los guiones de
  `tools/llave-integracion/`.
- **Cómo crearla en producción:** sección 9 de esa guía y Fase 11 de
  [`23_ERPNEXT_PRODUCCION.md`](23_ERPNEXT_PRODUCCION.md).
- **Lo que no hace:** no limita por IP (el ERP de producción llega por Cloudflare y la
  app ve la IP del proxy) y no firma cada pedido (HMAC con fecha): va por HTTPS, como la
  llave de ERPNext. Si algún día hace falta, se agrega sin cambiar las rutas.
- **Probado (2026-11-16)** en 8081 y 8083 con `tools/llave-integracion/prueba-llave.cjs`:
  las 75 comprobaciones pasan en los dos (llave válida e inválida, alcances, solo
  lectura, campos recortados contra la web, foto idéntica, límite de 300 con 429,
  revocar, auditoría). La pantalla de llaves se revisó en el navegador. En 8083 quedó
  la llave «ERP de pruebas (dev)» para el ERP de pruebas.

## ADR-119 · Los permisos de cada rol también se pueden definir en el ERP (2026-11-16)

**Contexto.** Qué puede hacer cada rol en la app se configura en Configuración →
Permisos (ADR-029). Con la integración, RR.HH. ya configura en el ERP los horarios, las
reglas y los documentos (ADR-116, ADR-117); el usuario pidió que los permisos sean una
opción más de la integración, y que sin integración siga rigiendo lo de la app.

**Decisión.** Viajan dentro de la misma copia de ajustes, en un bloque opcional
`app_permissions`. Acordado con el ERP el 2026-11-16.

- **Sin integración no cambia nada.** Rigen los permisos de la app si no hay ERP
  configurado, si la casilla de ajustes está apagada, o si el ERP manda
  `app_permissions` en `null` o no lo manda. En el ERP ese `null` es su interruptor
  «Los permisos los define el ERP» apagado: la forma limpia de devolver el control.
- **Solo las diferencias con fábrica,** igual que guarda la app:
  `{ "roles": { "<rol>": { "<clave>": true|false } }, "employees": { "<HR-EMP-…>": { "<clave>": true|false } } }`.
  Una clave que falta vale lo de fábrica, así un cambio de fábrica en la app llega solo a
  lo que el ERP no tocó. Las casillas de Frappe (0 y 1) valen como falso y verdadero.
- **Qué define el ERP:** los grupos Personal, Equipo y Toda la empresa
  (`PERMISOS_DEL_ERP`, 30 de los 44 permisos).
- **Qué se queda siempre en la app,** mande lo que mande el ERP: el grupo Sistema
  (usuarios, configuración, estos permisos, integraciones, auditoría, sueldos, reglas) y
  todo lo que tiene candado: lo que el admin no puede perder, lo que es solo del admin y
  «Aprobar los permisos de mi gente», que lo decide el organigrama. La app filtra por su
  catálogo: lo que no puede gobernar el ERP se descarta aunque venga.
- **El rol de cada persona lo sigue decidiendo el organigrama de la app.** No se amarra
  a los roles de Frappe.
- **Las excepciones por persona** llegan por código de empleado del ERP y la app las pasa
  a las cuentas de esa persona (por su vínculo). Quien no tiene cuenta no recibe nada.
- **Sin fechas de vigencia:** rigen desde que la app aplica la copia (y la caché de
  permisos, de 10 segundos). No hay nada que recalcular hacia atrás.
- **Lo que la app tenía guardado no se borra.** Mientras rige el ERP queda dormido para
  esas claves; si el ERP devuelve el control, vuelve a regir tal cual estaba.
- **La pantalla de la app** muestra lo que rige y deja de solo lectura las filas que
  define el ERP, con el aviso de dónde se cambian; el grupo Sistema se sigue editando
  ahí. Si alguien manda un cambio de una clave del ERP, la API lo ignora.
- **Marcar fuera de la oficina se cambia en los dos lados y queda igual en ambos**
  (pedido del usuario: "lo tiene en los 2, que se sincronicen"). Para eso hay un solo
  dueño: mientras rige el ERP, es el ERP.
  - Desde el ERP: es una excepción más por persona; la app la toma en su consulta.
  - Desde la pantalla Afuera de la app (ADR-066): la app no guarda nada propio. Se lo
    pide al ERP (`rrhh.app_permissions.integration_set_app_permission`, con el nombre de
    quien lo tocó), anota en su copia lo que pidió y rige en el acto; la consulta
    siguiente trae la versión nueva del ERP con lo mismo.
  - Si lo pedido es lo que ya le da su rol, la app manda `null` (borrar la excepción):
    el rol de cada cuenta solo lo conoce la app.
  - Si el ERP rechaza o no responde, no cambia nada en ningún lado y la app le muestra
    el motivo a quien lo tocó. No hay cola ni reintento: con el ERP caído no se habilita
    a nadie nuevo (quien ya estaba habilitado sigue marcando con la última copia).
  - Sin vínculo con un empleado del ERP no se puede guardar allá: la app pide vincular.
  - Se descartó "gana el cambio más reciente" comparando fechas: son dos relojes, los
    borrados necesitan lápidas en los dos lados y un valor que vuelve puede rebotar.
- **Encender no le cambia nada a nadie, si el ERP trae primero lo de la app.** El día que
  el ERP enciende su interruptor con el bloque vacío, todo volvería a fábrica (los
  cambios por rol de la app y toda la gente habilitada para marcar afuera). Por eso la
  app publica `GET /api/v1/integracion/permisos/actual` (alcance `personal`): lo que
  tiene guardado hoy como propio, en la misma forma del bloque (`roles`, `employees`) y
  `sinVinculo` con las cuentas que tienen excepciones y no están vinculadas. El ERP lo
  trae con un botón antes de encender.
- **Al devolver el control, marcar afuera no retrocede.** Cuando el ERP manda `null`
  después de haber definido los permisos, o la empresa apaga los ajustes o la
  integración, la app copia antes a lo propio quién podía marcar afuera ese día
  (auditoría `permisos.conservar_fuera`). Solo esa clave; lo demás vuelve a como la app
  lo tenía.
- **El catálogo lo publica la app:** `GET /api/v1/integracion/permisos/catalogo`, con
  cualquier llave válida (ADR-118). Trae los roles con su nombre y, de cada permiso que
  el ERP puede definir, la clave, el grupo, el nombre, la descripción, lo de fábrica por
  rol y `planilla: true` en los que cambian lo que llega a la planilla (aprobar permisos
  y horas extra, vacaciones, corregir marcas, revisar marcas de afuera, aprobar anticipos
  y préstamos, descuentos del mes). El ERP arma su pantalla con eso y guarda la última
  copia; así no se desfasa cuando la app suma un permiso.
- **Un bloque mal formado rechaza la copia entera,** como el resto de los ajustes: la
  app sigue con la copia anterior y se lo dice al ERP. Un rol o una clave que la app no
  conoce no es un error: se ignora, para que un lado pueda ir adelantado.
- **Sin migración.** La auditoría de quién cambió qué queda en el ERP; en la app queda
  la de cada versión de ajustes aplicada (ADR-117), que ahora dice si trae permisos.
- **En la app:** `permisos-app.ts` del dominio (leer, mezclar), `gobernableDesdeErp`,
  `PERMISOS_DEL_ERP` y `PERMISOS_DE_PLANILLA` en `libs/shared/src/permisos.ts`,
  `PermisosAccesoService`, `ErpAccesosService` (marcar afuera con el ERP rigiendo) y
  `LecturaController` en la API, y `permisos-config.ts` en la web.
- **Probado (2026-11-16)** contra la base de 8081 con un ERP simulado (cinco casos: el
  ERP no manda permisos; los define; guardar en la app mientras rige; bloque mal formado;
  el ERP devuelve el control o se apaga la casilla), más diez pruebas del dominio y el
  catálogo dentro de la prueba de la llave. La pantalla con el ERP rigiendo se revisó en
  8083. Marcar afuera en los dos sentidos, el ERP caído o rechazando, encender con lo de
  la app traído antes y apagar también pasan con el ERP simulado.
- **Probado contra el ERP real de desarrollo (2026-11-16, 8083 con el ERP de 8090):**
  - *El ERP lee la app:* con una llave de los siete alcances leyó el catálogo (4 roles,
    30 permisos) y `permisos/actual`; su vista previa dio los cambios esperados.
  - *Encender:* el ERP copió lo de la app y encendió; la app aplicó esa versión y a nadie
    le cambió un permiso (40 de 40 siguieron marcando afuera).
  - *De la app al ERP:* desde Afuera se quitó y se devolvió «marcar afuera» a una persona
    sin excepción (al ERP le llegó `false` y después `null`) y a una con excepción. Los
    cuatro cambios quedaron en el historial del ERP «desde la app», con quién y la hora.
  - *Del ERP a la app:* el ERP le quitó el permiso a una persona; en la siguiente lectura
    salió de los habilitados en Afuera.
  - *Errores:* una persona que no existe o una clave que no es `marcas.fuera` las rechaza
    el ERP (417, con su mensaje) y no cambia nada en ningún lado. La propia cuenta no se
    cambia su permiso (403 de la app, sin llegar al ERP).
  - *Apagar:* con esa persona todavía en «no», el ERP apagó. La app conservó a los 39
    habilitados y a ella la dejó sin el permiso, con excepción propia; después se le
    devolvió desde Afuera, ya sin llamar al ERP.
- **Corregido con esa prueba:** al conservar, la app borraba las excepciones propias que
  coincidían con el rol (dos personas con «marcar afuera» explícito quedaban solo por su
  rol). El permiso efectivo era el mismo, pero si después se apagaba en el rol lo
  perdían. Ahora una excepción propia que ya decía lo de ese día se queda. Es el caso 6
  de la prueba con ERP simulado.
- **Pendiente del lado del ERP:** que al encender compare siempre contra
  `permisos/actual` y avise de las diferencias, por si la app cambió mientras estaba
  apagado.

## ADR-120 · Integraciones: los apartados a la izquierda y uno solo a la vista (2026-11-16)

- **Contexto:** la pestaña Configuración → Integraciones había crecido fase por fase
  hasta medir más de tres pantallas de alto: nueve tarjetas abiertas a la vez, un
  párrafo largo arriba de cada una, los sentidos mezclados ("Ajustes de asistencia
  desde el ERP" vivía dentro de "4 · Días al ERP"), las llaves al fondo, y si el ERP no
  respondía el mismo error salía en rojo en seis lugares. El usuario pidió ordenarla
  ("está súper desorganizado y no se ve bien") y de dos bocetos eligió el A.
- **Decisión:** una columna a la izquierda con los apartados, agrupados por el sentido
  en que viaja el dato, y a la derecha uno solo.
  - **Conexión:** ERPNext.
  - **La app manda al ERP:** Marcas, Días calculados, Control diario, Permisos y
    vacaciones, Saldos de vacaciones, Anticipos y préstamos, Contacto.
  - **La app toma del ERP:** Personas (emparejar), Datos de la persona, Ajustes de
    asistencia.
  - **El ERP lee la app:** Llaves.
  - **Revisión:** Control de cada noche.
- **Cada fila de la columna** dice el estado en una línea ("30.331 en el ERP · al día",
  "Apagado", "2 con error") con un punto: verde al día, naranja para mirar, rojo con
  error, gris apagado. Sin pastillas.
- **Cada apartado** tiene la misma forma (`app-apartado-integracion`): título y una
  frase, las acciones, la barra con el interruptor, cada cuánto corre y la última vez,
  las cifras en grande, las tablas, y al costado "Cómo funciona" en frases cortas (el
  párrafo de antes, partido). Lo que necesita ancho (las tablas de fichas y de envíos)
  va debajo, a todo el ancho.
- **El ERP no responde: se dice una vez.** Un aviso arriba con el motivo y "Probar
  conexión". En cada apartado queda solo "En pausa: se vuelve a probar a las HH:mm".
  Con el ERP sin responder ya no se intenta leer el emparejado al abrir (era otro error
  en pantalla): el apartado Personas lo dice y se actualiza al volver la conexión.
- **Interruptores en lugar de casillas** (`app-interruptor`): muestran lo guardado y
  no cambian solos, así que si prender pide confirmación y se responde que no, no
  quedan dibujados al revés.
- **"Quién define cada cosa hoy":** en Ajustes de asistencia, una tabla (horarios,
  reglas de vacaciones, de anticipos y préstamos, de horas extra, documentos, permisos
  de cada rol) con "El ERP" o "La app" en cada fila, en lugar de la frase corrida.
- **El apartado vive en la dirección** (`?tab=integraciones&ver=control`): al
  actualizar sigue en el mismo, y el aviso del control de la noche abre directo el suyo.
  Al cambiar de pestaña, `ver` se quita.
- **Sin integración configurada** solo se ven Conexión y Llaves; la app sigue con lo suyo.
- **Pantallas angostas:** la columna pasa a ser un selector arriba.
- **Lo que no cambió:** ninguna función, ninguna ruta de la API ni lo que hace cada
  botón. "Prender todo" (ADR-065) se llama "Prender las tres de Solicitudes" y aparece
  en Permisos y vacaciones, Saldos de vacaciones y Anticipos y préstamos mientras falte
  prender alguno.
- **En la app:** `integraciones-config.ts/.html`, `apartado-integracion.ts`,
  `interruptor.ts`, `llaves-integracion.ts` y las clases `ig-*` de `styles.css`. Los
  bocetos quedaron fuera del repositorio.

## ADR-121 · Realinear lo guardado con el ERP y no escribir sobre lo de otra persona (2026-11-17)

- **Contexto:** de cada cosa que manda (marca, día, licencia, saldo de vacación), la app
  guarda el **nombre** del documento que el ERP le devolvió. Ese nombre no sirve como
  identidad si el ERP se restaura o se reemplaza por otro: la numeración vuelve a empezar
  y el mismo nombre pasa a ser de otra persona.
  - **En desarrollo (2026-11-16):** el ERP de pruebas se había reemplazado el 12/11 por una
    copia del de producción. Al volver la conexión, 8083 cambió los días de vacación de
    otra persona e intentó anular dos asignaciones ajenas (el ERP las rechazó solo porque
    tenían licencias).
  - **En producción (medido el 2026-11-17, solo leyendo):** el ERP se rehízo entre el 9 y el
    14 de octubre y la app conservó lo anotado antes. De las marcas mandadas del 1 al 8 de
    octubre, 24.480 apuntan a registros que el ERP ya no tiene y 2.528 a registros de otra
    persona; el ERP solo tiene marcas desde el 9 de octubre. 407 días de una persona
    apuntan a documentos de otra. Las 149 licencias y las 32 asignaciones sí coinciden.
- **Decisión del usuario (2026-11-17):** «los registros que tiene la app son correctos y
  ahí se guardan mejor; las marcas se mandan desde siempre, desde que los biométricos
  empezaron a funcionar».
- **Tres partes:**
  1. **No escribir sobre lo de otra persona** (`ErpnextCliente.esDe`, 433cabb). Antes de
     cambiar o anular una asignación, licencia, asistencia, marca o descuento de planilla
     se lee el documento: si su persona no es la esperada, no se escribe y queda el motivo.
  2. **No pisar una licencia que la app no conoce.** Si el día que la app quiere mandar ya
     tiene en el ERP una asistencia puesta por una licencia («On Leave», «Half Day»), no
     se anula ni se manda: queda con error y el motivo. Antes la app la anulaba por ser de
     su misma cuenta.
  3. **Realinear** (`ErpRealinearService`, `POST /integraciones/erpnext/realinear`). Vuelve
     a emparejar lo guardado con el ERP por lo que no cambia entre copias:

     | Qué | Se empareja por | Qué pasa después |
     |---|---|---|
     | Saldo de vacaciones | persona + «Vacación» (la del mismo inicio; si no, la más reciente) | El trabajador de siempre deja en el ERP los días de la app |
     | Licencia | persona + desde + hasta, solo las que creó la app | Se manda la que falta; se reemplaza la que difiere en tipo o medio día |
     | Día | persona + fecha, solo Presente o Ausente que creó la app | Se manda el que falta, se reemplaza el que difiere y se anula el que la app ya no quiere |
     | Marca | persona + hora | Se anota la que ya está; las demás se mandan, de la más vieja a la más nueva |

     Manda la app. Lo que el ERP tiene y la app no, no se toca.
  4. **Un día que está en los dos lados con distinto contenido se deja como lo tiene el
     ERP,** salvo que se pida reemplazarlo (`reemplazarDias`). La diferencia puede venir
     de que esta app tenga un horario o una marca distintos de los de quien lo mandó, y
     un día ya cerrado no se reescribe sin mirarlo. La lista los muestra uno por uno.
- **Siempre primero en seco.** Sin `aplicar` solo lee los dos lados y devuelve qué
  cambiaría, con el mismo planificador que usan los trabajadores, así que la lista es lo
  que de verdad haría. Con `aplicar` reemplaza lo guardado (se puede por partes:
  `saldos`, `licencias`, `dias`, `marcas`) y deja que los trabajadores hagan el resto.
  Queda en la auditoría (`integracion.realinear`).
- **Para desarrollo:** `tools/realinear-erp/realinear.cjs` llama a esa ruta contra una API
  local y guarda el informe fuera del repositorio.
- **Lista en seco de 8083 contra el ERP de pruebas (2026-11-17):** saldos, 2 cambios de días
  (los esperados); licencias, 29 emparejadas y 10 por mandar; días, 10.322 emparejados, 408
  por mandar (407 de la misma persona que falta en producción), 16 que sobran, 93 que no se
  mandan porque el ERP tiene una licencia que 8083 no conoce y 27 distintos; marcas, 2.775
  que ya están y 27.556 por mandar.
  - **Los 27 distintos** no son del motor: 23 son sábados de tres personas de Cochabamba,
    porque en 8083 el horario «CBBA-HORARIO» tiene el sábado de 08:40 a 18:30 y en
    producción de 08:40 a 13:00 (8083 da 0 horas donde producción dio 4); dos son de marcas
    cargadas a mano en 8083 y dos de otros días. Se dejan como están en el ERP.
- **Las marcas van con una pausa corta entre tandas,** para que el ERP siga atendiendo a los
  demás mientras entra el historial.
- **Lo que queda fuera:** los anticipos y préstamos y los descuentos de planilla de 8083
  (el ERP copiado no tiene ninguno) y el control diario, que el ERP guarda por persona y
  fecha y no por nombre.
- **Aplicado en 8083 el 2026-11-17 a las 10:30,** con el visto bueno del usuario: 27.556
  marcas, 408 días, 16 anulaciones, 10 licencias y 2 saldos, sin rechazos del ERP.
- **Los rechazos ya conocidos se conservan.** Una fila sin documento (días libres, boleta
  confirmada o un rechazo del ERP) queda como está hasta «Reintentar». Sin eso, la app
  habría reintentado el permiso Nº 56 de producción anulando antes la asistencia de ese día.
- **Ensayo de producción (2026-11-17, 11:20):** con una copia de la app y otra del ERP del
  mismo día cargadas en pruebas, la lista en seco dio solo lo que producción tiene viejo
  (27.067 marcas y los 407 días de HR-EMP-00056; saldos y licencias sin cambios; ningún día
  distinto). Aplicado en cinco minutos y medio, sin errores. Después: lista en seco en cero
  y control con días y saldos iguales en los dos lados. El paso a paso para producción y
  los tropiezos de los ensayos están en `23_ERPNEXT_PRODUCCION.md`, Fase 13.
- **Para producción** el mismo programa corre con `--produccion` y la cuenta de quien
  administra la app por variables de entorno.
- **La pantalla para decidir qué tomar y qué borrar (2026-11-17, pedido del usuario).**
  Configuración → Integraciones → Revisión → «Diferencias con el ERP». «Buscar diferencias»
  corre la lista en seco y la muestra; «Aplicar» la aplica con lo que se eligió:
  - **Lo que el ERP tiene y la app no** (marcas, licencias y asignaciones de vacación que
    creó la cuenta de la app y la app ya no tiene, por ejemplo una marca de prueba borrada de
    la app): «Dejar en el ERP» (lo que viene elegido), «Borrar/Anular en el ERP» o, para las
    marcas, «Traer a la app», que la crea como marca a mano anotada como ya enviada. Lo que
    no creó la cuenta de la app no se ofrece ni se toca. Antes de cada borrado se comprueba
    que el documento siga siendo de esa persona.
  - **Los días distintos:** «Lo del ERP» (lo que viene elegido) o «Lo de la app», uno por uno
    o todos.
  - **Informa** los días con una licencia del ERP que la app no conoce (no se tocan) y las
    fichas con marcas que no tienen persona del ERP, con un botón que lleva a Personas
    filtrado por «Con marcas, sin persona del ERP».
  - Lo que se decidió queda en la auditoría (`integracion.realinear`, con `decidido`).
- **Fichas viejas vinculadas (ensayo del 2026-11-17).** Ocho fichas inactivas de gente que
  está en el ERP (Yovaldo Melgarejo, Soledad Ramírez, Elmer Rodríguez, Joan Apaza, Luis
  Quispe con dos, Gonzalo Limachi y Guadalupe Aguilar) se vincularon en 8083: sus 3.161
  marcas entraron al ERP de pruebas sin errores, también las de las dos personas de baja.
  Solo van marcas: los días se siguen calculando con la ficha activa.
- **Pendiente:** llevarlo a producción (despliegue, lista en seco allá y recién entonces
  aplicar, con el sí del usuario).

## ADR-122 · Lo que se controla en el ERP: ajustes de sanciones, horas con goce y control diario (2026-11-17)

- **Contexto:** al revisar qué faltaba sincronizar antes de producción, el usuario pidió
  que «la mayoría de cosas se controle» en el ERP, con la regla de siempre: todo se
  registra en la app y se manda al ERP. Tres cambios, acordados con la sesión del ERP.
- **1. La sanción del mes se ajusta en el ERP.** Con la integración prendida y la persona
  vinculada, la app manda lo calculado (propuesta E8) y RR.HH. lo acuerda o lo ajusta en
  RR.HH. › Nómina › Descuentos del mes del ERP. En la app ya no se puede ajustar a esa
  persona (la API lo rechaza con el motivo y la pantalla no muestra el botón), y un ajuste
  guardado antes deja de aplicarse. Sin ERP, el ajuste sigue en la app como siempre.
  Caso que lo motivó: los descuentos de octubre de Guisela Yapiticona, ajustados a mano en
  la app y nunca mandados; su boleta de octubre ya está confirmada. Cómo se descuenta un mes
  ya confirmado lo decide el usuario con la sesión del ERP.
- **2. Los permisos por horas con goce también viajan** (contrato E7 extendido por el ERP,
  6bcbb80). Cada línea lleva `paid: true` y no suma en `hours`, que sigue siendo solo lo sin
  goce, lo único que descuenta. El ERP las guarda en el mismo registro y Nómina las muestra
  como «X h con goce». El motivo empieza con el tipo («Permiso con goce: …»). Si alguien
  tiene solo horas con goce, igual se manda. Antes, el permiso por horas con goce no llegaba
  al ERP de ninguna forma.
- **3. El control diario ya no se manda.** El ERP lo lee directamente de la app con su llave
  (`/integracion/reportes`), y el método `rrhh.attendance_days.integration_days` ya no existe
  en el ERP desde el 09/11. Se quitó el apartado de Integraciones; la API rechaza prenderlo y
  la casilla queda apagada aunque estuviera guardada prendida. En producción ya estaba
  apagada.
- **Un mes cerrado no se cobra (2026-11-18).** Decisión del usuario sobre octubre de Guisela
  Yapiticona: con la boleta del mes ya confirmada en el ERP, sus atrasos e inasistencias no se
  cobran. El ERP sigue sin guardar una propuesta de un mes confirmado; la app, al mandar, deja
  esas líneas anotadas como «no se cobran» (estado `fuera`) en lugar de pendientes. En 8083 se
  cerraron así las dos de Guisela; en producción quedan así la primera vez que se mande octubre.
- **Ensayado (2026-11-17)** en 8083 con la copia de producción contra el ERP de pruebas, con
  «Mandar a la planilla» de noviembre: la hora extra de Eduardo Pampa (E6), la hora sin goce
  de Sherlyn Apaza y las 5,5 h con goce de Jhammil Calle (E7), más la propuesta E8 del mes.
  La sesión del ERP lo comprobó en Nómina: los tres casos bien, la línea con goce no descuenta
  y 0 errores. Los que no tienen haber básico en el ERP de pruebas se guardan sin montos
  (`sin_estructura`).

## ADR-123 · Los asuetos del Calendario del ERP (2026-11-18)

- **Contexto:** el usuario pidió que la app lea los asuetos que RR.HH. aprueba en el ERP y se
  los muestre a cada persona: «hoy tienes asueto» con el motivo, y un aviso. Contrato acordado
  con la sesión del ERP: `gemmatex_inventory.rrhh.asueto_integration.integration_asuetos`, con
  `known_version` responde `unchanged`. Manda **todos** los aprobados, también los pasados, con
  las personas ya fijadas al aprobar (toda la empresa, una sucursal, un grupo como «Mujeres»),
  y las reglas del usuario: `holiday_over_asueto` y `asueto_keeps_vacation`.
- **Lectura:** con la integración prendida, cada 5 minutos y con «Traer ahora» en
  Configuración → Integraciones → Asuetos. **No depende** de «Tomar los ajustes de asistencia
  del ERP» ni fija su fecha de corte. La app reemplaza su copia entera
  (`integracion.erpnext.asuetos`): un asueto que el ERP anula o borra deja de valer. Una
  respuesta mal formada no se toma y sigue la copia anterior. Cada versión nueva queda en
  Auditoría (`integracion.asuetos_erp`).
- **En el cálculo** (reportes, y con él descuentos, días al ERP y la lectura con la llave):
  - De **día completo**: el día no es laborable para esa persona. No es falta ni atraso, no va
    como ausencia al ERP y no es día hábil, así que no gasta vacación. Una vacación o un permiso
    de ese día no cuenta (el asueto pasa por encima). Si la persona marcó, se ve como «Asueto
    trabajado», igual que un feriado trabajado: sus horas son de un día no laborable y no se
    pagan solas; se piden como horas extra (decisión del usuario, 2026-11-18).
  - **Por horas**: se espera el resto del horario, igual que un permiso por horas (si ese día
    no tiene ya un permiso).
  - Si ese día también es **feriado**, manda el feriado (quien trabaje cobra el recargo).
- **Vacaciones ya aprobadas (3.2a):** HRMS solo salta los feriados de la empresa, iguales para
  todos. Por eso la licencia de una vacación que cruza un asueto de día completo se manda
  **partida** alrededor de él: 10–14 con asueto el 12 va como 10–11 y 13–14. Si no queda
  ningún día, solo se anula. `erp_permiso` ahora tiene `parte`, y la clave es
  (permiso, parte). El planificador anula la licencia vieja y manda las partes. La sesión
  del ERP lo recomendó y el ERP no cambia. Los asuetos por horas no parten nada: el usuario
  decidió el 18/11 que un asueto de media jornada no devuelve medio día de vacación
  («la opción a»); solo el de día completo devuelve el día. Un medio día de vacación sobre
  un asueto de día completo no gasta nada (`diasDeConsumo` devolvía 0,5).
- **Lo que ve la persona:** en la web, «Mi día» dice «Hoy tienes asueto» con el motivo, y la
  semana marca el día como «Asueto» (celeste, distinto del feriado y del permiso). Mi asistencia,
  la ficha y el timesheet lo marcan igual. En el celular, el Inicio dice «Hoy tienes asueto…»
  y la semana dice «Asueto». A cada persona con cuenta le llega el aviso `asueto` (campana y
  push) por cada asueto nuevo o cambiado que todavía no pasó: «Tienes asueto el martes 10/11:
  motivo».

## ADR-124 · Las vacaciones colectivas se configuran en el ERP (2026-11-18)

- **Contexto:** el usuario pidió que las colectivas «se configuren en el ERP», eligiendo
  sucursal, área, cargo y persona por persona («que se pueda decidir quiénes entran y quiénes
  no»). Las aprueba Gerencia General y las de 2026 se regularizan. Además quiere una sola
  fuente, como con los feriados («no debe haber repetidos»).
- **Contrato** (ERP-INTERFAZ): `rrhh.collective_vacation.integration_collective_vacations`,
  con `known_version`. Va aparte de los ajustes y de los asuetos y no fija la fecha de corte.
  Manda solo las aprobadas, también las pasadas (`regularization`), con las personas fijadas al
  aprobar. Una aprobada no cambia: para corregirla se anula y se crea otra con otro `id`
  (`VC-#####`). Reglas: cuenta como vacación, sin saldo queda como préstamo, no cuentan
  feriados, asuetos ni días libres, y no se crea vacación sobre una licencia que ya existe ni
  sobre un día trabajado.
- **En la app:** cada colectiva pasa a ser una `vacacion_colectiva` con `erp_id`, sin usuario
  que la creó, y lleva un permiso de vacación aprobado por persona (ADR-060). Así gasta el saldo
  (sin saldo, queda prestado) y va al ERP como licencia «Vacación» con el envío de permisos de
  siempre, con el `VC-#####` en la descripción.
  - Se saltan los días que la persona ya tiene con otro permiso y los que marcó. Lo que queda se
    parte en tramos. Un tramo sin días hábiles no se crea.
  - El permiso queda a nombre de la primera cuenta admin, porque un permiso pide quién lo
    registró.
  - Se registra cuando cambia la versión o con «Traer ahora», que vuelve a pasar la lista
    completa.
  - La colectiva que deja de venir se anula: sus permisos se cancelan, vuelven al saldo y sus
    licencias se anulan.
- **Una sola fuente:** con la integración prendida y la lista traída, la app no deja crear
  colectivas propias ni anular las del ERP. La pantalla Vacaciones colectivas lo explica.
  Las que se registraron antes en la app quedan como están. El apartado nuevo «Vacaciones
  colectivas» de Integraciones muestra la lista y lo registrado.
- **Listas de feriados de HRMS:** la app también crea las del año siguiente cuando el ERP
  publica feriados de ese año. Sin lista, HRMS no salta esos feriados al contar una vacación.

## ADR-125 · Omisión de marca y atrasos repetidos, como alerta (2026-11-18)

- **Contexto:** el reglamento sanciona la omisión de marca (Art. 45 III, 46 V y 47) y la
  reincidencia en atrasos (Art. 46 V y 47). El usuario pidió que esas reglas también se vean en
  la app, pero «no rígido, sino como alerta», con la opción de no descontar. Las escalas vienen
  del ERP (`omission_scale` y `late_repeat` en `rules`). Sin ERP se usan las del reglamento:
  - **Omisiones:** 2 días → ½ día; 3 → 2 días; 4 o más → causal de destitución.
  - **Reincidencia:** 2 meses → 6 días; 3 → causal de destitución.
- **Qué cuenta (igual que el ERP):**
  - **Omisión:** un día laborable, sin permiso, en que la persona marcó algo pero le falta
    alguna de las marcas que espera su horario, también las del almuerzo. Cada día cuenta una
    vez. Un día sin marcas es inasistencia. Un día en que nadie de la sucursal marcó no cuenta.
  - **Reincidencia:** los meses del año calendario («la gestión») en que los atrasos
    acumulados pasan del último tramo de la escala (más de 120 minutos). Solo se calcula para
    quien llega a ese tramo en el mes que se mira, y se suman los meses anteriores que la app
    tiene calculados. Esos meses se guardan 30 minutos en memoria.
- **Nunca se descuenta sola:**
  - **Vinculado al ERP:** la alerta se ve, pero la resuelve RR.HH. en el ERP. El ERP cuenta las
    omisiones por su lado, con las correcciones de marca que RR.HH. carga allá, así que su
    cuenta puede dar menos días. Solo descuenta la llamada de atención emitida (DEOMI).
  - **Sin ERP:** RR.HH. elige «Descontar» o «No descontar», y por defecto queda en no. Si
    descuenta, se guarda en `descuento_mes` (concepto `omisiones` o `reincidencia`) con los días
    del escalón, y se suma al total del mes. Una causal de destitución no se descuenta: va por
    proceso interno.
- **Al ERP todavía no viaja nada.** Se acordó mandar en la propuesta E8 `omissions: {days,
  dates}` (para que el ERP compare con su cuenta) y `late_repeat: {months}` (para que lo muestre
  como alerta). La sesión ERP los agrega después de la actualización de ERPNext y con el visto
  bueno del usuario. Hasta entonces la app no los manda.
- **Dónde se ve:** en Descuentos del mes, una línea en la lista («3 omisiones de marca»,
  «Atrasos repetidos») y el detalle con los días, los meses y lo que diría el reglamento. Lo
  mismo en la página de descuentos de cada persona.

## ADR-126 · Vacaciones con una semana de anticipación, y la excepción urgente (2026-11-18)

- **Decisión del usuario:** las vacaciones se programan con una semana de anticipación «para la
  planificación». La semana son **7 días corridos**: si pide el 18/11, puede salir desde el 25/11,
  sin importar feriados ni domingos. Si es urgente, la pueden autorizar el jefe y RR.HH.
- **Regla:** `ConfigVacaciones` tiene un campo nuevo, `anticipacionCorridos`. Por defecto vale
  7 días corridos.
  - Lo guardado antes, sin el campo, sigue contando días hábiles con el horario de cada persona,
    como en el ADR-063.
  - Lo mismo con un ERP que manda `diasAnticipacion` sin `anticipacionCorridos` en
    `request_rules.vacation`. Se le pidió a ERP-INTERFAZ publicar 7 con `anticipacionCorridos: true`.
  - En la web, Vacaciones → Reglas tiene «días corridos» y «días hábiles».
- **Excepción:** en la Nueva solicitud, de la web y del celular, los días antes de la fecha
  siguen bloqueados hasta marcar «Es urgente: pedirla antes, como excepción».
  - La previa avisa en lugar de frenar.
  - La solicitud queda con `permiso.excepcion_anticipacion`.
  - Quien aprueba lo ve en la ventana de aprobar y en el detalle: «Pedida como excepción: con N
    días de anticipación… Al aprobar, autorizas la excepción».
  - El jefe autoriza al aprobar, y RR.HH. al confirmar, o registrándola por la persona como
    siempre, sin anticipación.
- **Las apps viejas** siguen andando: `GET /vacaciones/anticipacion` devuelve también
  `diasHabiles` (el mismo número que `dias`). Una app vieja dice «días hábiles», pero bloquea la
  fecha correcta, y no puede pedir la excepción.

## ADR-127 · Vacaciones solo por días completos (2026-11-18)

- **Decisión del usuario:** «las vacaciones no se pueden pedir medio día, sí o sí es día
  completo». Tampoco por horas, como ya era (ADR-096).
- **Al pedir:** la Nueva solicitud de vacaciones, en la web y en el celular, ya no muestra
  «¿Cuánto tiempo?». Con días elegidos dice «Las vacaciones se toman por días completos».
- **En la API** (vale también para las versiones viejas de la app):
  - Crear o corregir una vacación (`vacacion` o `a_cuenta_vacacion`) de medio día o por horas
    responde 400 con `VACACION_DIAS_COMPLETOS`. La previa lo muestra como freno antes de enviar.
  - RR.HH. ya no califica «a cuenta de vacación» un permiso de medio día ni uno por horas: le
    quedan con goce, sin goce, licencia médica, compensación u otro. En la web esa opción
    desaparece en esos casos.
- **Lo de antes queda como está:** las vacaciones de medio día ya aprobadas siguen contando medio
  día. En producción hay 4, del 31/10 al 14/11. Se pueden corregir en lo demás sin tocar lo que
  duran: la duración solo se revisa si cambia o si cambia el tipo.
- **No cambia:** las vacaciones colectivas (las define el ERP o RR.HH., no se piden) y los ajustes
  del kardex con fracciones (saldo inicial, tomadas antes, correcciones).
- **ERP:** ERP-INTERFAZ quitó `mediosDias` y `porHoras` de `request_rules.vacation` y sus casillas
  de RRHH › Configuración › Vacaciones. La sesión ERP hace que HRMS rechace una Leave Application
  nueva de vacación con `half_day`, sin tocar las que ya existen.

## ADR-128 · Medio día de cumpleaños (2026-11-19)

- **Decisión del usuario:** cada persona tiene un medio día por su cumpleaños. «Se habilita en la
  semana del cumpleaños y se puede pedir a fechas posteriores.» Detalles que él eligió:
  - **Ventana:** desde el lunes de la semana del cumpleaños hasta 30 días después del cumpleaños.
    Ejemplo: si cumple el jueves 10/12, vale del lunes 07/12 al sábado 09/01.
  - **Mitad:** la mañana o la tarde de un día que trabaje (no feriado ni día libre).
  - **Cuántos:** uno por cumpleaños. El 29/02 se cumple el 01/03 en los años no bisiestos.
  - **Aprobación:** como un permiso: lo aprueba el jefe, RR.HH. lo confirma, la persona sube la
    hoja firmada y RR.HH. lo registra. Es con goce, no usa el saldo de vacaciones y no tiene la
    anticipación de las vacaciones.
- **Tipo nuevo `cumpleanos`** en `TipoPermiso` (migración `20261119120000_permiso_cumpleanos`).
  La regla vive en el dominio (`libs/domain/src/permisos/cumpleanos.ts`, con pruebas): la ventana,
  el freno y sus textos.
- **API:**
  - `GET /permisos/cumpleanos` devuelve la ventana abierta o la próxima y si ya se pidió. RR.HH.
    puede pasar `empleadoId`.
  - `POST /permisos` con `tipo: 'cumpleanos'` exige medio día con `mitad` de un solo día, dentro de
    la ventana y que no haya otro del mismo cumpleaños (sin contar rechazados ni cancelados).
  - Quien lo pide para sí necesita además la ventana abierta hoy. RR.HH. que lo registra por otra
    persona solo necesita que la fecha caiga en una ventana.
  - Corregir la fecha vuelve a revisar todo eso.
  - La fecha de nacimiento sale de la ficha de la app. En producción, 46 de 46 activos la tienen.
- **Web y celular:** «Medio día de cumpleaños» aparece en «¿Qué necesitas?» solo con la ventana
  abierta y sin pedir todavía.
  - El calendario deja elegir un solo día de la ventana; después se elige la mañana o la tarde.
  - El motivo es opcional; si queda vacío va «Mi medio día de cumpleaños».
  - Ícono de regalo en la web y de torta en el celular.
- **ERP:**
  - Va como Leave Type **«Permiso por cumpleaños»** (is_lwp 0, allow_negative 1, sin asignación),
    que la app crea como los demás. La licencia lleva `half_day` y `half_day_date`.
  - La planilla no descuenta nada, porque es con goce.
  - La sesión ERP agregó un respaldo en HRMS: solo medio día de un solo día, y uno por persona a
    menos de 180 días.
  - ERP-INTERFAZ actualizó la nota de «Asueto por cumpleaños» en el catálogo de permisos del ERP.
  - El «Onomástico» (1 día) del reglamento queda aparte, sin cambios (decisión del usuario del 19/11).
- **Base legal:** es la «licencia por cumpleaños» del **DS Nº 4708 de 01/05/2022, Art. 2 I c)**.
  - Lo que dice: media jornada laboral con el 100 % de la remuneración y sin cargo a vacaciones,
    presentando la cédula de identidad, siempre que la jornada sea de 8 horas.
  - Vale para todos los trabajadores bajo la Ley General del Trabajo.
  - El decreto no fija qué día se toma. La ventana de la empresa no lo contradice, y la empresa la
    da a todos, sin la condición de las 8 horas.
  - Se decidió dejarla en medio día. La fila «Asueto por cumpleaños» del catálogo del ERP cita
    «DS Nº 4708 de 01/05/2022, Art. 2 I c (licencia por cumpleaños) · Reglamento Interno Art. 21 III b».
  - La ley no usa la palabra «onomástico».

## ADR-129 · El medio día de un sábado es el sábado entero (2026-11-20)

**Decisión del usuario:** «Los sábados es completo, no es medio día… Debería ser hasta 1. Lo mismo con
permisos.» El sábado (08:40 a 13:00) ya es media jornada; antes se partía por la mitad (08:40 a 10:50 y
10:50 a 13:00).

- **Regla:** un día de **hasta 5 horas** de horario ya es medio día. El medio día lo cubre entero, sea
  la mañana o la tarde, y no se elige la mitad. En producción los turnos cortos son de 3 h 50 y 4 h 20
  (sábados); todos los demás tienen 8 h 50 o más, así que solo cambian los sábados.
- Vale para todo medio día: el de cumpleaños, los permisos y las licencias.
- **Motor** (`libs/domain/src/motor/permiso-parcial.ts`): `MEDIO_DIA_DIA_CORTO_MIN = 300` y
  `diaCortoEsMedioDia()`. `ventanaMedioDia()` devuelve el día entero; sin nada que esperar, el reporte
  lo trata como día con permiso: no hay falta ni atraso y suma 0,5 días.
- **Web y celular:** en ese día no aparece «Por la mañana / Por la tarde»; dice que el horario ya es de
  medio día y que el permiso lo cubre entero (con las horas). Se manda como la mañana.
- **Sigue igual:** el medio día vale 0,5 días en el saldo, en los descuentos y en el ERP (`half_day`).
- **Hacia atrás:** el reporte se recalcula, así que el medio día ya aprobado en un sábado (en producción,
  una vacación del sábado por la mañana) pasa a cubrir el sábado entero.

## ADR-130 · La mañana de una cosa y la tarde de otra (2026-11-20)

**Decisión del usuario:** se tiene que poder pedir, por ejemplo, el medio día de cumpleaños por la mañana
y un permiso por la tarde; RR.HH. decide si esa tarde es con goce o sin goce. Caso real: Guisela (permiso
Nº 206 de producción, medio día del 20/11 sin mitad, por trámites en la tarde).

- **Regla:** con otro permiso vigente o en trámite en esas fechas, solo se acepta **la otra mitad del
  mismo día**: los dos son medio día de un solo día, con su mitad dicha y distinta. Cada uno sigue su
  camino (jefe, RR.HH., hoja firmada) y su tipo.
- **No se acepta:**
  - la misma mitad dos veces;
  - un día entero, varios días o unas horas junto a otro permiso;
  - una tercera vez («Ese día ya tienes medio día por la mañana y otro por la tarde.»);
  - un día corto como el sábado, que ya es medio día (ADR-129);
  - si el que está no dice la mitad (versiones viejas): RR.HH. tiene que corregirlo antes (Corregir →
    medio día por la tarde, con su razón).
- **Dominio:** `libs/domain/src/permisos/mitades.ts` (`sonLasDosMitades`, `frenoMismoDia`). La API lo
  revisa al pedir y al corregir fechas o lo que dura (`revisarMismoDia`).
- **Asistencia:** el reporte junta las dos mitades: el día queda cubierto entero (sin falta) y suma
  1 día de permiso. `permisoTipo` es el de la mañana y `permisoOtro`, el de la tarde; la ficha dice
  «X por la mañana · Y por la tarde».
- **Saldo, descuentos y ERP:** cada permiso cuenta su 0,5 por su cuenta. Al ERP van dos licencias de
  medio día (`half_day`) en la misma fecha.
- **Probado en 8081:** mañana con goce y tarde sin goce (las dos entran, día sin falta y con 1 día de
  permiso), la misma mitad, día entero, tercera vez, sábado, uno sin mitad y la corrección de RR.HH.;
  los datos de prueba se borraron.

## ADR-131 · Los datos de cada persona vienen del ERP (2026-11-21)

**Decisión del usuario** (relevada por la sesión ERP y confirmada aquí: «todo debemos traerlo de
ERP»): el ERP es la fuente de los datos de cada persona y del organigrama; la app los lee y no los
edita. Lo que es de la app (sede donde marca, pin, horario, cuenta y rol) no viaja.

- **Canal:** `gemmatex_inventory.rrhh.people_integration.integration_people(known_version)` →
  personas, puestos del organigrama y unidades; `integration_photo(employee)` → la foto. Si el ERP no
  tiene el método, la app sigue leyendo Employee como antes (`personasErp`). Dominio en
  `libs/domain/src/integraciones/erp-canal-personas.ts`.
- **Fase 1 (esta):** además de lo de siempre (nombres, nacimiento, ingreso, correo, baja), el ERP
  manda el teléfono, el carnet (`número-complemento lugar`), los contactos de emergencia (reemplazan a
  los de la app, en su orden) y la foto (se baja solo si cambió su huella). Todo queda con candado en
  la web y en el celular. La app ya no manda el contacto al ERP. Si el ERP no tiene un dato, la app
  conserva el suyo (no se borra nada).
- **Cargo:** el de su puesto del organigrama (manda el organigrama); sin puesto, el de la ficha del
  ERP. Si el puesto y la ficha del ERP **no coinciden** (sin mayúsculas ni tildes), la app no cambia el
  cargo: queda como «El organigrama y la ficha del ERP no coinciden» hasta que RR.HH. los alinee en el
  ERP (paso 0 del 2026-11-21).
- **Fichas dobles:** los datos van solo a la ficha activa; la inactiva guarda el vínculo.
- **Unidad y puesto:** se guardan en `erp_vinculo` (`unidad`, `puesto`, `puesto_id`, `foto_sha`) y se
  ven en la ficha, solo para mostrar.
- **Fase 2, el catálogo de cargos copiado del organigrama:** un cargo por título sin sucursal
  (`title_base`), con su área (las que falten se crean con el nombre del ERP), superior (el que más se
  repite entre sus puestos), nivel («Nivel N» → 1 a 5, «Gobierno»), relación (Línea, Staff, Asesoría
  externa) y jefatura = `heads_area`. Se copia al traer los datos, solo si cambió, y queda auditado
  (`cargos.desde_erp`); después se recalculan los roles. Con el catálogo del ERP, en Configuración →
  Cargos solo se cambian los suplentes, el visto bueno y a quién se avisa; no se crean, quitan ni
  renombran cargos. Un organigrama vacío no borra nada. En 8083: 33 → 32 cargos («Encargado de Almacén
  Llojeta» pasó a ser «Encargado de Almacén», como en el ERP); los Encargados de Almacén con operadores
  en su sede pasaron a jefe; «Responsable de Mercado y Gestión Comercial» reporta al Jefe Comercial.
- **Fase 3, la baja nace en el ERP:** con la integración prendida y la persona vinculada, «Inactivo» en
  la app (página de la persona y pestaña Equipo biométrico) **solo suspende el acceso**: cierra su cuenta
  (auditado con «acceso suspendido; la baja se registra en el ERP») y la persona sigue activa. La baja
  llega del ERP (Left o Inactive) como siempre. Volver a activar en la app sigue permitido. Sin ERP, todo
  igual que antes.
- **Fase 4, varios cargos:** «Otros cargos» del kardex del ERP (`other_positions`) se guardan en
  `erp_vinculo.otros_cargos` (con el nombre del catálogo). Quien tiene un cargo como otro cargo también lo
  ocupa (aprueba a los de abajo, como ERP con `other_employees`). Los permisos de una persona con varios
  cargos los aprueban **los jefes de todos sus cargos**: un grupo por jefatura distinta
  (`permiso.grupos_aprobacion`); dentro de cada grupo aprueba cualquiera; el permiso vale («aprobado por
  el jefe») cuando aprobaron todos, y un rechazo de cualquiera lo rechaza. Quien ya aprobó su parte no la
  ve más en su bandeja; alguien más arriba en la cadena aprueba lo que falta. El visto bueno previo sale
  del primero de sus cargos que lo pida (Encargado Operativo de su sede). Los jefes de sus otros cargos
  la tienen en su equipo (ven su asistencia) y pasan a jefe. La web dice por cada jefe «aprobó» o
  «coordina el reemplazo y aprueba».
  Probado en 8083 con Gonzalo Limachi (Encargado de Producción + Asesor Comercial Mostrador): visto
  bueno de Marian, Jefe de Operaciones aprueba su parte (sigue «solicitado»), Jefe Comercial aprueba
  y queda aprobado; la prueba se borró.
- **Reglas del usuario del 2026-11-21** (relevadas por la sesión ERP): los jefes de todos sus cargos
  reciben la solicitud **a la vez** y cada uno da su **ok, con una observación** si quiere. Si uno de esos
  jefes es un puesto con la **última palabra** (`final_say` del ERP; hoy el Jefe Comercial), su grupo va
  al final, decide y es el único que puede rechazar; los demás solo dan su ok. Sin ese puesto, todos
  coordinan (cualquiera puede rechazar). El Jefe Comercial entra solo si la persona tiene un cargo que
  sube a él. Rige en todo lugar, no solo en sucursales.
- **Visto bueno desde el ERP:** con los vínculos `prior_approval` del organigrama, el visto bueno de cada
  cargo se copia del ERP (el cargo que más se repite) y queda con candado en la app; en 8083 sumó
  «Asesor Comercial Digital ← Encargado Operativo de Sucursal».
- **El Encargado Operativo imprime la asistencia de su gente** (pedido del usuario, 2026-11-21: «las que
  se hacen en reporte», `/reportes/empleado/:id/imprimir`): quien da el visto bueno a una persona la
  tiene a cargo: la ve en Mi equipo y en Reportes, la imprime, y por eso pasa a jefe (`jefe_area`). En
  8083 los 5 Encargados Operativos pasaron a jefe; Marian ve a Gonzalo y no a la gente de otra sede.
- **Orden:** a todos los jefes les llega a la vez y aprueban en cualquier orden; el que tiene la última
  palabra solo se muestra al final de la lista.
- **Siguen:** fase 4 (resto), varios cargos por persona (`other_positions`) con aprobación de los
  jefes de todos sus cargos.
- **Probado en 8083** contra el ERP de pruebas: 25 carnets, 45 fotos, unidad y puesto en 48 fichas; la
  ficha inactiva de 00046 sin cambios. La actualización automática alcanzó a cambiar 6 cargos en
  conflicto antes de esta regla; se volvieron atrás en 8083, con auditoría.
- **Casilla «Leer el canal de personas» (2026-11-27, sí del usuario):** el 24/11 el deploy de 58749cb
  lo aplicó solo en producción, porque bastaban «activa» y «automático»: 45 fotos, 25 carnets, el
  catálogo de cargos y 9 personas a jefe. Ahora tiene su propia casilla, apagada de fábrica
  (`integracion.erpnext.canal`). Apagada, los datos vienen de Employee como antes: el carnet vuelve a
  ser solo del ERP (la app borra su copia), la foto y el teléfono se vuelven a editar en la app, el
  catálogo de cargos se edita de nuevo en la app y los otros cargos ya no se actualizan. En 8083,
  con la copia del 20/11, apagarla solo quita los 25 carnets: sin cambios de cargo ni bajas.
- **Conformidad después del jefe (2026-11-27, decisión del usuario: «al Jefe Comercial primero, después
  al Encargado Operativo»):** el ERP publica `links[].after_approval` y, por persona,
  `people[].after_approval` (`erp_vinculo.conformidad_de`). El permiso guarda un grupo más con
  `conformidad: true`: le llega a quien la da recién cuando aprobaron todos los jefes, solo da su ok (con
  observación) y no rechaza; el jefe sí puede rechazar mientras tanto. Alguien más arriba en la cadena no
  la reemplaza. Si no hay nadie en el puesto o su cuenta está suspendida, la etapa se salta. Quien la da
  tiene a esa gente a cargo (Mi equipo, Reportes, imprimir). El visto bueno previo ahora también se lee
  persona por persona (`people[].prior_approval`, `erp_vinculo.visto_bueno_erp`): si el ERP dice que no lo
  lleva, no lo lleva, aunque su cargo lo pida en otras sucursales. Probado en 8083 con los 3 Asesores
  Comerciales Digitales de LPZ, el Jefe Comercial y la Encargada Operativa de LPZ.

## ADR-132 · Ninguna marca se pierde y las horas fuera del horario por tramos (2026-11-28)

**Contexto.** El usuario, el 27 y 28/11: las marcas de la noche (Carlos Vargas a las 23:34, David
Quispe, Wilmer Quispe) estaban en la base pero no salían en ninguna pantalla ni iban al ERP. En un
día con horario, el reporte solo tomaba las marcas de la ventana del horario (de 05:40 a 21:30 entre
semana, hasta las 16:00 el sábado). Y en las ferias del sábado la app del celular se cerraba con «Ya
marcaste todo» después de la salida de las 13:00. Decisiones del usuario: la tarde del sábado es hora
extra (la mañana es el horario); la entrada después del almuerzo puede ser a cualquier hora y no tiene
atraso; sin hora tope; el domingo, todo es extra y al triple; el feriado también al triple; el sábado,
sin el tope de 2 h; cada marca fuera del horario (reloj, celular o a mano) le avisa al jefe directo según
el organigrama; deciden el jefe directo o RR.HH., el primero que lo haga. Rige desde el 28/11.

**Decisión** (`MARCAS_EXTRA_DESDE = '2026-11-28'`; lo anterior no cambia):
- **El día toma todas las marcas de su fecha**, no solo las de la ventana. Si quedó una entrada sin su
  salida, la primera marca de la madrugada siguiente (antes de las 05:00) es de ese día.
- **Salida tardía** (`ReglasDia.salidaTardia`): sin salida en su ventana, una marca posterior a la
  salida del horario la ocupa. Si las tardías son impares, la primera cierra el horario (el sábado, la
  del almuerzo de las 15:00); si son pares, la última es la salida.
- **Tramos extra** (`libs/domain/src/motor/tramos.ts`): las marcas se leen en orden y de a pares
  (entrada y salida). Cuenta lo trabajado después de la salida del horario; sin horario (domingo, día
  libre, feriado, permiso del día entero), todo. Dos marcas a menos de 5 minutos son una, y un tramo de
  menos de 5 minutos no cuenta. Una entrada sin su salida no cuenta (`tramoAbierto`). Ejemplo: sábado
  08:40 · 15:00 · 16:00 · 22:00 da 13:00–15:00 y 16:00–22:00, 8 h.
- **`/reportes`** suma a cada día `marcasDelDia` (todas, en orden, con su `rol` o null si es extra),
  `marcasExtra`, `salidaElegida`, `tramosExtra`, `horasTramosExtra` y `tramoAbierto`. `huerfanas` sigue
  igual. Lo leen la web, la app, el Excel y el ERP (control diario y Attendance).
- **RR.HH. elige qué es una marca** (`marca_eleccion`, `POST /marcaciones/:id/rol`): «Usar como salida»,
  «Usar como entrada» o «Volver a lo automático», desde el ⊕ del reporte, que ahora muestra lo que es
  cada marca, el reloj y cómo queda el día. Una por rol y día; con auditoría.
- **Fuera del horario** (ADR-107): desde el 28/11 entran también las marcas del reloj y las manuales, y
  las horas son las de los tramos. Deciden el jefe directo (quienes aprueban sus permisos, uno por cargo,
  sin la conformidad: `AreasService.jefesDirectosPorEmpleado`) o RR.HH.; en la web, Marcas de afuera →
  Fuera del horario; en la app, Mi equipo → Fuera del horario. La persona sigue sin enterarse hasta el
  aviso de fin de mes.
- **Aviso por cada marca** (`AvisoMarcaFueraService`, cada minuto, `marca_fuera_horario`): a los jefes
  directos, o a RR.HH. si no tiene; por la campana y push. La primera vuelta solo guarda hasta dónde se
  miró (no avisa lo de antes del deploy).
- **Reglas de horas extra:** `topeAplicaSabado` (de fábrica false; el mismo nombre y sentido que en
  `request_rules.overtime[]` del ERP, donde las versiones de antes del 28/11 dicen true). El tope del
  sábado y el feriado al triple (máximo entre su recargo y el del descanso) rigen desde el 28/11.
- **App 2.12.0:** el botón de marcar nunca se cierra: después de las marcas del horario (y en un día sin
  horario) sigue con «Entrada» y «Salida»; el sábado, la que sigue a la del mediodía es la «Entrada
  después del almuerzo».

## ADR-133 · La asistencia del mes para firmar, por sucursal (2026-11-30)

**Contexto.** El usuario quiere que cada encargado imprima la asistencia de toda su gente y la haga
firmar. Hasta ahora el jefe solo tenía el Timesheet por área (sin minutos ni totales) y la hoja de cada
persona de a una; el responsable de una sucursal sin cargo de mando (Luis Quispe, Llojeta) no imprimía
nada, y varias personas quedaban en dos equipos a la vez (jefe del cargo y visto bueno de la sucursal).

**Decisión (del usuario).**
- **Cada persona firma una sola hoja** (`FirmasService.repartirHojas`): si su sucursal tiene
  responsable, la de la sucursal; si no (LPZ), la de su jefe directo del organigrama (el primero que
  le aprueba los permisos, `jefesDirectosPorEmpleado`); sin jefe directo, la de RR.HH.
- **El responsable de la sucursal** se elige en Configuración → Sucursales («Imprime la asistencia para
  firmar», `sucursal.firma_usuario_id`). Vacío = cada jefe directo. Puede ser cualquier cuenta activa,
  aunque sea trabajador.
- **Para firmar** (`/firmas`, en el menú solo para quien tiene alguna hoja; RR.HH. ve todas): el mes
  (de fábrica, el que se cerró) y por hoja dos impresiones: la hoja resumen (el Timesheet en oficio
  apaisado, una fila y una firma por persona) y la hoja de cada persona (sus marcas día por día con las
  firmas del trabajador, del responsable y de RR.HH.). Las dos van **con horas y minutos**: cada persona
  sabe lo que firma.
- API: `GET /reportes/firmas` (las hojas de quien pregunta, con su gente) y `GET /reportes/firmas/:clave`
  (la asistencia de esa hoja; 403 si no es suya). Las páginas de impresión de siempre leen `?hoja=`.

## ADR-134 · Tolerancia de un día o unos días, que pone RR.HH. (2026-11-30)

**Contexto.** El 30/11 hubo paro y el usuario pidió poder dar tolerancia por un día o por un rango de
fechas, y que RR.HH. pueda ponerla. Hasta ahora la tolerancia con vigencia existía solo en
Configuración → Tolerancias (permiso `configuracion.gestionar`, que RR.HH. no tiene), con ventanas
técnicas, una sola sucursal o persona por regla, y con los ajustes del ERP prendidos la del ERP la
tapaba entera. Ese día, con su sí, se puso a mano en producción una regla de 30 min para Oficina
Central, Llojeta, Ceibo y Satélite (`regla_tolerancia` 2 a 5, vigencia 30/11).

**Decisión (del usuario).**
- **Qué perdona:** los atrasos (llegar tarde, volver tarde del almuerzo, salir temprano) hasta los
  minutos elegidos (30 min, 1 hora, 2 horas u otro, de 5 a 240) o **todo el día**. **Faltar sigue
  siendo falta**: para eso están los permisos y los asuetos del ERP.
- **Encima de la tolerancia de siempre**, sea la de la app o la del ERP: rige la mayor
  (`conToleranciaDia`). Con dos el mismo día, la que da más (`toleranciaDelDia`).
- **Para quién:** toda la empresa, unas sucursales o unas personas (las dos listas suman). Hasta 31 días
  seguidos; lo permanente sigue en Configuración → Tolerancias.
- **Quién:** el permiso nuevo `tolerancias.dia` («Tolerancia de un día», grupo Toda la empresa): de
  fábrica RR.HH. y el admin; está entre los permisos de planilla porque cambia los descuentos.
- **Las vacaciones colectivas no cambian:** siguen solo en el ERP (ADR-124), en RRHH → Configuración →
  Turnos y horarios → Vacaciones colectivas, con la aprobación de Gerencia General.

**Cómo.**
- Tabla `tolerancia_dia` (desde, hasta, motivo, minutos o NULL = todo el día, `sucursal_ids`,
  `empleado_ids`, quién la puso, anulada y quién la anuló). No se borra: se anula, y esos días vuelven
  a contar con la tolerancia de siempre. Auditoría: `tolerancia_dia.crear` y `tolerancia_dia.anular`.
- El cálculo (`ReportesService.construir`) la aplica a cada día, así que rige en Reportes, Timesheet,
  Mi asistencia, el kardex, los descuentos, lo que va al ERP y la lectura con la llave. Cada día lleva
  `tolerancia {id, motivo, minutos}`: el detalle del día dice «Tolerancia de 30 min: Paro de
  transporte» y el Timesheet lo muestra al pasar el mouse.
- Pantalla **Tolerancias** (`/tolerancias`, menú RR.HH.): calendario de dos toques (un día o un rango),
  motivo, cuánto, para quién, «Ver quiénes entran» y «Poner para N personas»; al lado, las puestas con
  quién las puso y «Anular».
- API: `GET /tolerancias-dia`, `GET /tolerancias-dia/opciones`, `POST /tolerancias-dia/previa`,
  `POST /tolerancias-dia`, `POST /tolerancias-dia/:id/anular`.

**También en el ERP (pedido del usuario, mismo día).** «Esto también debe estar en Configuración →
Tolerancias del ERP». Contrato acordado con la sesión ERP:
- **El ERP las pone** en RRHH → Configuración → Turnos y horarios → «Tolerancia de un día» (DocType
  «Gemmatex Tolerance Day», `TD-#####`; toda la empresa, unidades, áreas o personas; sin aprobación;
  HR Manager) y las publica en `gemmatex_inventory.rrhh.tolerance_days.integration_tolerance_days`
  (`known_version` → `unchanged`): todas las no anuladas, también las pasadas, con `employees` ya
  resuelto. La app las lee cada 5 minutos con la integración prendida (sin depender de los ajustes),
  copia entera en `integracion.erpnext.tolerancias_dia` (auditoría `integracion.tolerancias_erp`),
  las aplica junto con las suyas y las muestra en /tolerancias como «Puesta en el ERP · se anula
  allá». Una con unidades o áreas y sin personas no alcanza a nadie.
- **El ERP lee las de la app** en `GET /integracion/config/reglas` › `tolerance_days`
  (`APP-TD-n`, `scope`, `branches`, `employees` resuelto con los `HR-EMP-…`), las muestra sin poder
  editarlas y las aplica en sus dos recálculos (marca corregida por RRHH y banco de horas).
- **El medio día por ingreso tardío** se corre igual en los dos lados: es ½ día cuando el atraso, ya
  restada la tolerancia que rige, pasa de 30 − 5 = 25 min. En la propuesta E8 de la app
  (`tardeParaInasistencia`): con 30 min de tolerancia, pasados 55 min brutos; con «todo el día»,
  nunca. Antes, el E8 contaba ½ día con más de 30 min brutos aunque hubiera tolerancia.

## ADR-135 · Ninguna marca se pierde, en cualquier fecha (2026-12-01)

- **Contexto:** el usuario mostró a Romel Limachi el 26/11. Marcó la entrada (08:51) y la salida al
  almuerzo (12:59) en el reloj, y la salida a las 21:34 con el celular (aceptada). La de las 21:34 no
  salía ni en la ficha ni en Reportes. ADR-132 hizo que el día tome todas las marcas de su fecha, pero
  solo desde el 28/11. Antes de eso, una marca fuera de la ventana del horario (18:30 + 3 h = 21:30)
  no la tomaba ningún día.
- **Decisión:** el día toma todas las marcas de su fecha **en cualquier fecha**. Antes del 28/11, la de
  más queda en «otras marcas» y el cálculo no cambia. La salida tardía como salida, la madrugada
  siguiente y los tramos extra siguen rigiendo desde el 28/11 (decisión del usuario del 28/11: «lo
  anterior queda igual»). **RR.HH. puede elegir qué es una marca** («Usar como salida» o «como
  entrada», en Editar marcas) en cualquier fecha: así se arregla un día de antes del 28/11 sin
  agregar una marca a mano.
- **Medido en 8083** (copia del 20/11), del 1 al 20/11: aparecen 8 marcas que se perdían (2090 → 2098:
  Carlos Vargas, David Quispe, Wilmer Quispe, Eduardo Pampa, de noche en la feria). Ningún atraso ni
  ninguna falta cambia. Un día sin marcas en su horario pero con una marca de noche (Carlos, 14/11)
  pasa a «para revisar». En los descuentos deja de ser inasistencia de día entero y va a revisar.

## ADR-136 · Acomodar las marcas en el horario y horas extra que registra RR.HH. (2026-12-01)

- **Contexto:** con el caso de Romel (26/11), el usuario pidió que RR.HH. pueda acomodar cada marca
  en su lugar del horario (entrada, salida y entrada del almuerzo, salida) de forma ordenada, y
  registrar horas extra día por día, también de días ya pasados. Planificado y coordinado con la
  sesión ERP antes de escribir código.
- **Decisiones del usuario:**
  - La extra cuenta **después de la salida del horario**, de a pares de marcas y sin el almuerzo: de
    lunes a viernes desde las 18:30; el sábado desde las 13:00, menos el almuerzo si se va a almorzar
    (08:40 · 14:00 · 15:00 · 19:00 = 13:00–14:00 + 15:00–19:00 = 5 h). Sin horario, todo el día.
  - Si llegó tarde, el atraso se mantiene y se descuenta aparte: no le quita horas extra.
  - Lo que registra RR.HH. **no tiene tope** (RR.HH. revisa); hasta 16 h por día, como acepta el ERP.
  - La marca manual pide solo el motivo.
  - Las correcciones se hacen en los dos lados (la app y el ERP), sin quedar distintas (pendiente,
    con la sesión ERP: canal `integration_attendance_adjustments`, `origenes` y `ajustesErp` en
    `/reportes`; «Anular» en el ERP; bloqueo de meses con boleta confirmada; «Entrada almuerzo»).
  - La persona podrá pedir que le arreglen un día desde la app; lo aprueba solo RR.HH. (pendiente).
- **Acomodar** (Editar marcas → «Acomodar en el horario»): cada lugar del horario con un selector de
  las marcas del día, «sin marca» o «agregar» (marca manual con la hora del horario). Lo que no va en
  ningún lugar queda como marca extra. `PUT /marcaciones/acomodo {empleadoId, fecha, marcas:[{marcacionId,
  rol}]}` reemplaza todo lo elegido ese día (lista vacía: vuelve a lo automático); auditoría
  `marca.acomodar`. `marca_eleccion.rol` acepta ahora `salida_descanso`, `entrada_descanso` y `extra`
  (la marca no ocupa ningún lugar, ni la salida tardía). Rige en cualquier fecha.
- **Los tramos extra se leen en cualquier fecha** (antes, solo desde el 28/11). El aviso al jefe por
  cada marca fuera del horario y sus decisiones siguen rigiendo desde el 28/11.
- **Horas extra** (`/horas-extra`, menú RR.HH., permiso `permisos.gestionar`): persona y mes, cada
  día con sus marcas (las sueltas en naranja), los tramos, lo que dan (con el mínimo y el redondeo, sin
  tope) y lo que ya hay. RR.HH. marca los días, ajusta las horas (H:MM) y registra. Quedan como
  `hora_extra` aprobada con `origen: 'rrhh'`, visible para la persona y en la planilla del mes. Un día
  que la persona pidió y espera se resuelve en la bandeja; lo decidido antes se reemplaza.
  `GET/POST /horas-extra/registro`. Al ERP (E6) cada línea lleva `origin`.
- **Correcciones en los dos lados (hecho el mismo día, probado con la sesión ERP en 8083 ↔ gemmatex-dev
  con una persona de prueba, ya borrada):**
  - La app lee `gemmatex_inventory.rrhh.attendance_adjustments.integration_attendance_adjustments`
    (`known_version`) cada 5 minutos con la integración prendida: la corrección vigente de cada persona,
    día y lugar (`entrada | salida_almuerzo | entrada_almuerzo | salida | extra`). Copia entera en
    `integracion.erpnext.correcciones`; auditoría `integracion.correcciones_erp`.
  - En el cálculo, la hora del ERP reemplaza la marca que ocupaba ese lugar (que deja de contar),
    **salvo que en la app se haya acomodado ese lugar o cargado esa marca manual después** de la
    corrección del ERP: gana la más reciente.
  - Las horas extra corregidas en el ERP pasan a `hora_extra` aprobada con origen `erp` y van al E6;
    si en la app se registró ese día después, gana la app; con 0 h queda rechazada; la que el ERP anula
    se cancela.
  - Cada día de `/reportes` (y de `/integracion/reportes`, que lee el ERP) lleva `origenes` (de dónde
    sale cada lugar: reloj, celular, manual, acomodada, erp; y `extra`), `ajustesErp` (la versión
    aplicada: con ella el ERP deja de poner sus correcciones encima y solo muestra) y
    `rectificacionPendiente`. En Acomodar, el lugar corregido en el ERP lo dice.
  - Del lado del ERP (sesión ERP): «Anular» con motivo, sin corregir en meses con boleta confirmada,
    «Entrada almuerzo», horas extra sin tope (0 a 16 h).

## ADR-137 · Pedir permisos de días pasados: un control de RR.HH. (2026-12-02)

- **Contexto:** una persona quería pedir desde el celular un permiso de días que ya pasaron. La app no
  lo dejaba (el calendario empezaba en hoy), pero la web sí y la API no lo frenaba: cada lado decía
  otra cosa. El usuario pidió un control para dejar o no dejar, igual en la web y en la app.
- **Decisión (del usuario):**
  - Un permiso nuevo del catálogo, **«Pedir permisos de días pasados»** (`permisos.pasados`, grupo
    Personal), en Configuración → Permisos, por rol y con excepciones por persona. **De fábrica no lo
    tiene nadie.** Los días que vienen se piden siempre, con las reglas de siempre.
  - **Hasta cuántos días atrás** lo elige RR.HH. en esa misma pantalla: de 1 a 60 días hábiles (los de
    su horario, sin feriados) o sin límite. De fábrica, 5. Ajuste `permisos.pasados` `{dias}`; auditoría
    `permisos.regla_pasados`.
- **Cómo:**
  - La API lo exige al pedir para uno mismo (`fechaDesde` antes de hoy): sin el permiso, «No puedes pedir
    permisos de días que ya pasaron…»; con él, hasta el día que da la regla. Vale para permisos y
    vacaciones. RR.HH. que registra por otra persona no tiene límite; el medio día de cumpleaños sigue
    con su ventana.
  - `GET /permisos/pasados` → `{puede, dias, desde, hoy}` para los calendarios; `PUT /permisos/pasados
    {dias}` (permiso `permisos.configurar`).
  - Web (Nueva solicitud): los días antes de `desde` salen apagados, con la explicación. App 2.12.2+32:
    el calendario empieza en `desde` y las flechas van a meses anteriores cuando la regla lo deja (sin
    límite, un año). Hasta que la persona actualice la app, la 2.12.1 sigue sin dejar días pasados.

## ADR-138 · Horarios especiales por fechas: las ferias (2026-12-02)

- **Contexto:** en las ferias del 13 al 15/11 y del 25 al 28/11 la gente entró tarde (10:00 a 15:56) y
  salió de noche (20:00 a 23:34), con el horario que les dio el encargado de cada feria. La app les
  contaba 100 a 389 min de atraso, ½ día y falta los sábados sin marca a la mañana. Asignar otro horario
  por persona (Configuración) era solo del admin, sin fecha de fin y de a una persona; el banco de horas
  del ERP no llega a la app de producción porque solo rige con los ajustes del ERP prendidos.
- **Decisión (del usuario):** una pantalla para RR.HH.: un rango de fechas, el motivo, el horario que
  RR.HH. ponga (cambia según el encargado de cada feria) y las personas. Esos días el atraso se calcula
  contra ese horario, coordinado con el ERP para que allá tampoco cuente. Lo de fuera de ese horario
  cuenta como horas extra, por ahora.
- **Cómo:**
  - Tabla `horario_especial` (desde, hasta, motivo, `bloques` de uno o dos tramos, `por_dia` para los
    días distintos —`[]` = no trabaja—, `empleado_ids`, quién lo puso, anulado). Hasta 62 días. No se
    borra: se anula. Auditoría `horario_especial.crear` / `.anular`. Permiso `horarios.especiales`
    (Toda la empresa; de fábrica RR.HH. y admin; de planilla).
  - En el cálculo (`turnoDelDia`), el horario especial manda sobre el de siempre y sobre el del ERP: rige
    en Reportes, Timesheet, Mi asistencia, días hábiles de vacaciones, descuentos, horas extra y lo que va
    al ERP. Con dos el mismo día, gana el último puesto.
  - Cada día de `/reportes` e `/integracion/reportes` lleva `horarioEspecial {id, origen, motivo}`; el
    turno se llama «Especial: motivo» y `asignaciones[].esperado` ya trae ese horario. La ficha lo dice.
  - Pantalla **Horarios especiales** (`/horarios-especiales`, menú RR.HH.): calendario, motivo, entrada y
    salida (con almuerzo opcional), los días distintos (como arriba / otro horario / no trabaja), las
    personas, y la lista de los puestos con «Anular».
  - ERP (sesión ERP, con el sí del usuario allá): mostrar «Horario especial: motivo» en el Control diario
    y que su banco de horas no pise esos días. Publicar su banco de horas aparte queda para después.
- **Probado en 8083:** feria del 13 al 15/11 (viernes 10:30 a 23:30, sábado y domingo 14:00 a 22:30) a
  Carlos Vargas y David Quispe: el 13/11 pasan de 104 min de atraso y ½ día a 0; David el 14/11 (15:14
  contra 14:00) queda con 69 min.

## ADR-139 · Unir los registros de una persona y el vínculo con el ERP en su página (2026-12-06)

- **Contexto:** cada registro de la app es «una sucursal + un ID del biométrico». Al trasladar a alguien,
  el equipo nuevo no lo conoce y la app crea otro registro: sus marcas quedan partidas. En producción:
  Emerson Apaza (154 con la cuenta, ID 13 de Llojeta; 139 con el ID 2 de Satélite), Yovaldo Melgarejo
  (148/156), Wilmer Quispe (95/106), Luis Alberto Quispe (146/150) y Monica Ruiz (151/155). Vincular con
  el ERP o desvincular solo se podía en Integraciones → Personas.
- **Además, un ID se reusa:** el ID 2 de Satélite fue de Luis Quispe hasta el 14/09 y se lo dieron a
  Emerson el 25/11. El registro 139 tiene las marcas de los dos. Al vincular 139 con Emerson
  (HR-EMP-00058) el 06/12, sus 81 marcas fueron al ERP como de Emerson, también las 61 de Luis.
- **Decisión (del usuario):** en la página de la persona, una parte para elegir el vínculo con el ERP y
  desvincular, y unir los dos registros «con la misma cuenta», pasando todas las marcas. Se puede deshacer
  («Separar»). Vale la ficha del que queda; del otro solo lo que le falte.
- **Cómo:**
  - `empleado.unido_a_id`: el registro unido queda inactivo y fuera de las listas (Empleados,
    Integraciones → Personas). El receptor le sigue reconociendo su ID, pero la marca va al que quedó
    (`alQueQuedo`); el nombre del equipo se sigue guardando en el unido.
  - Tabla `union_empleado` con `movidos`: las filas que pasaron (marcas, marcas del celular, permisos,
    horas extra, anticipos, ajustes de vacaciones, descuentos, envíos y marcas del ERP, reglas, horarios,
    requisitos, ficha y foto si al que queda le faltaban, el vínculo del ERP —el del otro se guarda y se
    quita si los dos iban a la misma persona—, tolerancias y horarios especiales que lo nombraban).
    «Separar» devuelve todo, también las marcas que su ID mandó después de unir.
  - **Fecha de corte:** solo pasa lo de esa fecha en adelante; lo de antes va a quien tenía el ID (por
    ejemplo, Luis) o se queda en el registro unido. La previa la sugiere sola cuando las marcas del otro
    tienen un hueco de 30 días o más.
  - Frenos: ya unido, los dos con cuenta, la cuenta en el otro (queda el de la cuenta), vinculados a
    personas distintas del ERP, o el que queda como «No va al ERP» y el otro vinculado. Avisos: horas extra
    el mismo día o permisos que se pisan.
  - El ERP se corrige solo: el envío de marcas borra del ERP la marca cuya ficha ya no va a esa persona y
    la manda a la nueva (ADR-049).
  - Rutas `GET /empleados/:id/union`, `POST /empleados/union/previa`, `POST /empleados/union`,
    `POST /empleados/union/:id/separar` con el permiso nuevo `empleados.unir` (Toda la empresa; de fábrica
    RR.HH. y admin). `GET /integraciones/erpnext/personas/:id` (vínculo, sugerencia, lista del ERP con quién
    más tiene a cada uno y cuántas marcas ya están allá).
  - Web, pestaña **Equipo biométrico**: tarjeta «Integración con el ERP» (Cambiar o Elegir, Desvincular,
    No va al ERP; estos dos piden confirmar y dicen cuántas marcas se borran del ERP) para quien gestiona
    integraciones, y «Otros registros de esta persona» con «Unir con otro registro» (elegir, cuál queda,
    desde cuándo, a quién va lo de antes, qué pasa) y «Separar».
- **Probado en 8081** (sin ERP): 139 (ID 2 Satélite) unido a una persona PRUEBA con corte el 25/11 y lo de
  antes a Luis (146): 54 marcas a Luis, 6 al que queda; una marca del reloj con el ID 2 llegó al que
  queda; «Separar» dejó todo como estaba. En 8083, la tarjeta del ERP contra el ERP de pruebas (solo
  lectura).

## ADR-140 · Préstamos: el tope de la indemnización y sin sanción escrita (2026-12-07)

- **Contexto:** en la reunión de RR.HH. se pidió que el préstamo no pase de la indemnización acumulada y
  que no se preste a quien tenga un proceso disciplinario. Hasta ahora anticipos y préstamos tenían el
  mismo tope: el menor entre 3 sueldos y el finiquito estimado entero (ADR-058/059), y el bloqueo por
  persona (ADR-074) cerraba los dos a la vez.
- **Decisiones del usuario (07/12, cerradas con la sesión ERP):**
  - El tope del préstamo es el menor entre 3 sueldos y la **indemnización por tiempo de servicio** (la
    primera línea del finiquito, con el mismo sueldo: básico + bono de antigüedad, promedio de 3 boletas).
  - **Un solo cupo:** lo que debe y lo que está en trámite de anticipos y préstamos se resta de ese tope.
    Después, el menor con `prestamo.maxBs`. **El anticipo no cambia** (sigue con el finiquito entero).
  - **Sin sanción escrita en 6 meses** (memorándum, llamada de atención escrita, suspensión; la verbal
    no cuenta), editable. Niega el préstamo, no el anticipo. Las sanciones viven en el ERP.
  - Rigen como las demás reglas: solo con `activas: true` y desde la fecha de su versión. Lo ya aprobado
    no cambia.
- **Contrato con el ERP** (`integration_settings`):
  - `request_rules.advance_and_loan[].prestamo.topeIndemnizacion` (bool) y `.sinSancionMeses` (entero
    1–60 o null = no se revisa).
  - `employees[].loan = {indemnity_bs, sanction: {date} | null}`, solo mientras alguna versión lo pida.
    `sanction.date` es la fecha de la última sanción escrita confirmada; el ERP no manda el tipo.
    `indemnity_bs` va null: la estima la app (si algún día viene con número, la app usa ese, con el tope de
    3 sueldos).
- **Cómo quedó:**
  - Dominio: `ReglasFinanzas.prestamo.topeIndemnizacion/sinSancionMeses`, `FiniquitoEstimado.topeIndemnizacion`,
    `elegibilidadFinanzas` con `disponibleIndemnizacion` y `sancion`; el lector del ERP lee los campos
    nuevos y `PersonaErp.prestamo`.
  - API: el préstamo se mide contra la indemnización al pedir, en la bandeja y el detalle de RR.HH. y al
    aprobar. Texto para la persona: «Tienes una sanción escrita vigente: podrás pedir un préstamo desde
    el dd/mm/aaaa» (fecha de la sanción + N meses). `PUT /config/finanzas` acepta los dos campos; si una
    app de antes no los manda, quedan como estaban.
  - Web: Nueva solicitud usa lo que se puede pedir de cada tipo cuando las reglas mandan (antes mostraba
    solo el tope del finiquito; la app del celular ya lo hacía). Configuración → Anticipos y préstamos:
    casilla del tope de la indemnización y, con las reglas del ERP, la ventana de sanciones. App del
    celular: el interruptor en su pantalla de reglas (sin compilar).
- **Probado:** el lector con lo que manda hoy el ERP de pruebas (8090: `topeIndemnizacion: true`,
  `sinSancionMeses: 6`, `loan` en las 58 personas, ninguna sanción). En 8081, con una persona de 1 año y
  8 meses y Bs 4.000 (datos temporales, ya borrados): préstamo hasta Bs 6.733,33 (antes Bs 12.000),
  anticipo igual (40 %); un pedido de 8.000 rechazado; con 6.000 en trámite quedan 733,33; RR.HH. ve el
  mismo tope. La sanción, con pruebas del dominio. 8083 no lee las reglas del ERP (la casilla de ajustes
  está apagada allí).

## ADR-141 · Eliminar una solicitud y corregir con el calendario de rango (2026-12-09)

- **Contexto:** hay vacaciones registradas que no debían existir, sobre todo colectivas que cayeron
  antes del ingreso de la persona. En producción (lectura del 09/12) son 3, todas del 06/06/2026:
  Armando Ayo y William Mamani (ingreso 01/09/2026) y Brissa Asturillo (08/06/2026). RR.HH. no tenía cómo
  quitarlas: Cancelar es solo del solicitante y antes de registrarse.
- **Decisión del usuario (09/12):** una opción **Eliminar** debajo de Corregir, en el menú ⋯ de la
  solicitud; las borra RR.HH., no nosotros. Y el formulario de Corregir con el calendario de rango que ya
  usan Tolerancias, Horarios especiales y Anuncios, en lugar de dos selectores de fecha.
- **Cómo quedó:**
  - API: `POST /permisos/:id/eliminar {razon}`, solo con `permisos.gestionar`, en cualquier estado que
    no esté cerrado (solicitado, aprobado por el jefe o registrado). La solicitud pasa a `cancelado`, como
    al anular una colectiva; así sale del saldo, del kardex, de la asistencia y del ERP. Queda en auditoría
    `permiso.eliminar` con lo que era (estado, tipo, fechas, documento y colectiva) y el motivo. El detalle
    trae `eliminacion {cuando, por, razon}`. No manda aviso a la persona.
  - ERP: el envío de permisos anula su Leave Application en la vuelta siguiente (5 min). La sesión ERP
    confirmó que alcanza: `on_cancel` borra el Leave Ledger Entry, el saldo de RRHH › Vacaciones solo
    cuenta las aprobadas con docstatus 1, y ningún gancho frena la anulación.
  - Colectivas del ERP: no se vuelven a crear para quien RR.HH. se la eliminó (sus días cuentan como ya
    tenidos), y se saltan los días antes de la fecha de ingreso. El ERP filtra por `date_of_joining`
    solo al aprobar la colectiva, y la lista queda fija aunque después se corrija la fecha. Las
    colectivas hechas en la app ya dejaban fuera a quien entró después.
  - Dominio: el recorrido dice «Eliminada por RR.HH.», con quién, cuándo y el motivo; lo siguiente es
    «RR.HH. la eliminó: no cuenta.». La app del celular lo muestra sin cambios porque lee el recorrido de
    la API.
  - Web: Eliminar en el menú ⋯, con un diálogo que dice qué se borra y pide el motivo; arriba de la
    solicitud queda el aviso con el motivo, y el estado dice «Eliminada». Corregir usa
    `app-calendario-rango`, con un solo día si se toca una vez. Después de corregir se vuelven a
    calcular los días hábiles, el saldo y el calendario: antes quedaban los del rango viejo, por ejemplo
    «5 de 1».
- **Probado en 8081** con RR.HH. de dev:
  - Eliminar exige el motivo, no deja eliminar dos veces y saca la vacación del kardex.
  - Corregir del 16–17/01 a solo el 16 pasa a «1 de 1».
  - Los datos de prueba se devolvieron a como estaban.


## ADR-142 · Amigo invisible: un anuncio fijado que ve una sola persona (2026-12-16)

- **Contexto:** para la Navidad, RR.HH. hace una dinámica de amigo invisible. El sorteo ya está
  hecho; falta decirle a cada persona a quién le regala, con un aviso y fijado en Anuncios.
- **Decisiones del usuario (16/12):**
  - Las parejas las trae RR.HH.; la app no sortea.
  - Entran las personas que se eligen; esta vez, Illampu (OFICINA_CENTRAL), Satélite y Ceibo.
  - La notificación va sin el nombre.
  - Las parejas las ven RR.HH. y el admin.
- **Cómo quedó:**
  - **Base:**
    - `anuncio.para_usuario_id` es el anuncio para una sola persona.
    - Tablas `amigo_invisible` (título, mensaje, quién y cuándo, terminado) y
      `amigo_invisible_pareja` (quién da, quién recibe, su anuncio).
    - Migración `20261216120000_amigo_invisible`.
  - **API (Anuncios):**
    - El alcance deja ver el anuncio con `paraUsuarioId` solo a esa persona. Tampoco lo ven
      quien gestiona el tablón ni quien lo mandó, así que no se puede abrir ni por enlace.
    - No se edita ni se borra desde el muro, y no lleva comentarios.
    - El DTO trae `soloParaMi`.
    - La lectura (vieron X de Y) cuenta a esa persona sola.
  - **API (Amigo invisible):** `GET /amigo-invisible`, `GET /amigo-invisible/participantes`,
    `POST /amigo-invisible` y `POST /amigo-invisible/:id/terminar`, con el permiso
    `anuncios.amigo_invisible` (de fábrica RR.HH. y el admin; queda en la app aunque el ERP
    defina los permisos).
    - Al crear valida las parejas: nadie a sí mismo, una vez cada uno al dar y al recibir, y
      nadie en otro sin terminar.
    - Hace un anuncio fijado por cada persona con cuenta: «Te tocó regalarle a Nombre
      (Cargo).», el mensaje y «Solo tú ves este anuncio.».
    - Avisa con `aviso_general`: el título y «Mira a quién le regalas: está fijado arriba
      en Anuncios. Nadie más lo ve.» (`AVISO_AMIGO_INVISIBLE` en shared), con `anuncioId`
      para abrirlo. La app instalada ya muestra ese aviso con su texto, sin APK nuevo. No
      depende del interruptor «Anuncios nuevos»: le llega a todos.
    - Terminar archiva los anuncios.
  - **Web:**
    - Página `/anuncios/amigo-invisible`: sucursales, lista pegada (Excel, `->`, `;`, ` - `)
      con los nombres buscados sin tildes, tabla «Le regala a», vista previa, «Enviados» con
      las parejas, «Lo vio» y Terminar.
    - Botón «Amigo invisible» en Anuncios para `anuncios.amigo_invisible`.
    - La tarjeta dice «Fijado · Solo para ti» y no muestra Comentar.
  - **App del celular:** sin cambios ni APK nuevo. Lo muestra como un fijado más; la API
    manda «Solo para ti» como nombre del área, y eso es lo que dice debajo del autor.
- **Probado en 8081** (sin celulares con push registrados, así que no salió nada a nadie):
  - 5 parejas, una de ellas sin cuenta.
  - Cada persona ve solo la suya, arriba. RR.HH. no la ve en el muro, y abrir la de otra persona
    da 404.
  - Comentar da 400. Las notificaciones salen sin el nombre.
  - Las validaciones funcionan.
  - La lista pegada cargó 5 parejas y explicó las 2 que no pudo leer.
  - Terminar la sacó del muro.
  - Los datos de prueba se borraron.
- **Corrección del mismo día:** en producción los roles trabajador y jefe de área tienen
  `anuncios.empresa` (publican para todos). Con ese permiso cualquiera abría la pantalla y
  veía las parejas, así que el amigo invisible pasó a su propio permiso. Probado en 8081 con
  los roles como en producción: el trabajador recibe 403 al listar, al pedir los participantes y al enviar; RR.HH. envía.
  La persona ve «Solo para ti», y el trabajador y RR.HH. no ven su anuncio.
- **El aviso dice dónde mirar (mismo día, pedido del usuario):** antes decía «X publicó "Tu
  amigo invisible"». Ahora es un `aviso_general` con el texto de arriba; el push lleva al
  anuncio. Probado en 8081: el aviso trae el título, ese texto y la ruta al anuncio.
- **La lista de RR.HH. tal cual (mismo día):** la planilla real tenía 43 parejas de 5
  sucursales. Había cuatro personas que no están en la app, una letra cambiada, un nombre corto del
  biométrico y dos personas con dos registros.
  - `amigo_invisible_pareja` acepta un nombre en vez de un empleado (`da_nombre`,
    `recibe_nombre`, migración `20261216190000_amigo_invisible_de_fuera`). La API recibe
    un id o un texto. Quien no está en la app no recibe anuncio; a quien le regala, sí, con
    ese nombre.
  - «Llenar con la lista» busca en todas las sucursales, marca las que entran, deja afuera
    al resto, salta el número y los títulos, y acepta una letra de diferencia o el nombre
    corto. Con dos registros del mismo nombre elige el que tiene cuenta. Lo que leyó
    distinto queda en «Revisa».
  - El nombre del anuncio sale sin puntos («Mauricio.Ramos» → «Mauricio Ramos»).
  - Probado: el código de la pantalla leyó las 43 parejas contra la gente de producción
    (solo lectura) y cada una coincide con su fila. En 8081, una pareja con alguien de
    fuera llegó con su nombre y RR.HH. la ve como «No está en la app».
