# 30 · API para la app móvil (Flutter)

> Mapa de la API que usa la app del celular (`apps/movil`), sacado del
> código. Es la **misma API que usa la web**; lo único propio de la app es la
> sesión con token y el celular registrado, y marcar fuera de la oficina
> (ADR-066, secciones 0.2 y 10). Lo que todavía falta está al final, en
> **Huecos**.
>
> Alcance: lo del trabajador y del jefe (Inicio, Mi asistencia, Solicitudes,
> Vacaciones, Agenda, Anuncios, Notificaciones, Mi perfil, Auth). Lo de
> administración se queda en la web.

## 0. Lo general

### 0.1 Base y transporte

| Tema | Cómo es hoy | Dónde |
|---|---|---|
| Prefijo | Todo cuelga de **`/api/v1`**. Única excepción: `GET /healthz` → `{ ok: true }` (sin prefijo ni sesión). | `apps/api/src/main.ts` (`setGlobalPrefix('api/v1', { exclude: ['healthz'] })`) |
| Servidor | NestJS sobre Fastify. Cuerpo JSON; límite de **15 MB** por pedido (por las fotos en base64). | `main.ts` |
| POST sin datos | Mandar `{}` como hace la web (aprobar, cancelar, marcar leídas…). Fastify responde 400 a un cuerpo vacío con `Content-Type: application/json`. | `apps/web/src/app/core/api.service.ts` |
| CORS | Solo `WEB_ORIGIN` con credenciales. No afecta a una app nativa; sí a un build de Flutter web. | `main.ts`, `config.ts` |

En el resto del documento las rutas se escriben **sin** el prefijo: `GET /permisos/mios` es `GET {servidor}/api/v1/permisos/mios`.

### 0.2 Autenticación: cookie en la web, token en la app (ADR-066)

| Paso | Web | App del celular |
|---|---|---|
| Entrar | `POST /auth/login` → el usuario y la cookie **`asistencia_sesion`** | `POST /auth/movil/login` → `{ token, expira, usuario, celular }`, sin cookie |
| Cada pedido | la cookie | `Authorization: Bearer <token>` |
| Vencimiento | fijo: `SESSION_TTL_HOURS` (72 h) | `SESSION_TTL_MOVIL_DIAS` (30 días) **desde el último uso**: se renueva sola |
| Salir | `POST /auth/logout` | igual, con el token |

`SessionGuard` toma la cookie y, si no hay, el Bearer. En la base se guarda
solo el sha256 del token (tabla `sesion`, con `cliente` `web` o `movil` y,
en la app, el celular). Usuario inactivo o sesión vencida → 401.

**El login de la app** manda además su celular:

```ts
loginMovilSchema = {
  email, password,
  celular: {
    instalacion: string /* UUID que la app crea al instalarse */,
    secreto: string /* 32..200, lo crea la app y lo guarda en el almacenamiento seguro */,
    nombre?: string /* "samsung SM-A515F" */, plataforma?: 'android' | 'ios' | 'web', versionApp?: string,
  },
}
// respuesta
{ token: string; expira: string; usuario: UsuarioSesion; celular: { id; estado: 'activo' | 'inactivo' | 'pendiente' | 'rechazado' | 'revocado'; nombre } }
```

No es el IMEI (las apps no lo pueden leer). El primer celular de cada persona
queda `activo` (puede marcar fuera de la oficina); los siguientes quedan
`inactivo` (entran a la app pero no marcan). El mismo identificador con otro
secreto → 401. Cerrar sesión no cambia el celular; reinstalar la app sí.

Los permisos viajan en la sesión (`UsuarioSesion.permisos`) y se recalculan
en cada pedido: un cambio del admin aplica sin volver a entrar.

Archivos: `apps/api/src/auth/*`, `apps/api/src/config.ts`, `libs/shared/src/auth.ts`.

### 0.3 Permisos del catálogo (ADR-029)

`RolesGuard` exige un permiso solo donde hay `@Permiso(...)`. **Casi todo lo
del trabajador no tiene `@Permiso`**: la regla vive en el servicio (lo propio
sale de `u.empleadoId`; lo ajeno, de la cadena de mando del organigrama). Sin
permiso → `403 { message: 'No tienes permiso para esta accion' }`.

| Permiso (`libs/shared/src/permisos.ts`) | De fábrica | Qué habilita en la app |
|---|---|---|
| `adelantos.pedir` | todos | Pedir anticipo (1 cuota) |
| `prestamos.pedir` | todos | Pedir préstamo (2 a 12 cuotas) |
| `permisos.aprobar` | jefe_area, rrhh, admin | Etapa 1 de los permisos de su gente. Fijo "organigrama": el rol `jefe_area` lo pone la cadena de mando (ADR-024). |
| `permisos.gestionar` | rrhh, admin | Aprobación final, calificar, ver todo |
| `adelantos.aprobar` | rrhh | Aprobar/rechazar anticipos y préstamos |
| `adelantos.ver` | rrhh, admin | Ver los anticipos de todos |
| `reportes.ver` | jefe_area, rrhh, admin | "Estado de mi equipo" (`/dashboard/metricas`) |
| `agenda.equipo` / `agenda.todos` | jefe / rrhh, admin | Ausencias y cumpleaños de su gente / de todos |
| `tareas.equipo` / `tareas.todas` | jefe / rrhh, admin | Asignar tareas a su gente / a cualquiera |
| `eventos.grupos` / `eventos.ajenos` | jefe / rrhh, admin | Invitar grupos / tocar eventos ajenos |
| `anuncios.equipo` / `anuncios.empresa` | jefe / rrhh, admin | Publicar (queda en la web) |
| `vacaciones.gestionar` | rrhh, admin | Ver vacaciones de otros |
| `vacaciones.ver` | todos | Ver mis vacaciones: sin él no va ninguna tarjeta de vacaciones (Inicio, Mi perfil, Solicitudes) ni el saldo, aunque tenga los dos de abajo; las vacaciones se siguen pidiendo (ADR-110) |
| `vacaciones.activos` | todos | Ver el saldo propio sin duodécimas: Total días, lo prestado y la próxima activación (ADR-106) |
| `vacaciones.saldo` | rrhh, admin | Ver además las duodécimas y el libro; sin él `/vacaciones/mias` llega con `saldoVisible: false` (ADR-076) |
| `asistencia.historial` | rrhh, admin | Ver la asistencia propia de meses anteriores; sin él `/mi-asistencia` recorta al mes en curso (ADR-076) |
| `sueldos.ver` | **solo admin** (no se delega) | Sueldo de otros. El propio lo ve cada uno sin este permiso. |
| `marcas.fuera` | nadie (se da por persona) | Marcar fuera de la oficina desde la app |
| `marcas.fuera.revisar` | rrhh, admin | Revisar las marcas de afuera de todos y aprobar celulares. El jefe revisa las de su gente sin este permiso. |

La web decide qué mostrar con `usuario.permisos.includes(clave)`; la app debe hacer lo mismo.

### 0.4 Fechas y horas

| Dato | Formato | Ejemplos |
|---|---|---|
| Fechas en query y body | `YYYY-MM-DD` (regex `^\d{4}-\d{2}-\d{2}$`) | `desde`, `hasta`, `fecha`, `fechaDesde` |
| Columnas de solo fecha en respuestas (`@db.Date`) | ISO a medianoche UTC: `"2026-10-09T00:00:00.000Z"`. **Leer los 10 primeros caracteres**; no convertir a hora local. | `permiso.fechaDesde/fechaHasta`, `tarea.fechaLimite`, `ficha.fechaNacimiento/fechaIngreso` |
| Instantes | ISO 8601 UTC con `Z` | `creado`, `enviadoEn`, `leida`, `aprobadoJefeEn`, `evento.inicia/termina` |
| Horas de marcas y del turno | Hora local de la sucursal, sin zona: `"HH:MM"` (reporte del día) o `"HH:MM:SS"` (`/mi-asistencia/dia`) | `asignaciones[].esperado`, `marca`, `huerfanas[]`, `marcas[].hora` |
| Eventos de todo el día | Se guardan `T00:00:00Z` a `T23:59:59Z`: leerlos como fechas | `todoElDia: true` |
| Eventos con hora (body) | Debe empezar con `YYYY-MM-DDTHH:mm`. La web manda **ISO UTC** (`toISOString()`); sin zona, el servidor lo leería en su propia zona. | `POST /eventos` |
| "Hoy" | En la zona de la empresa (`America/La_Paz` por defecto). Tomarlo de `GET /agenda/resumen` → `hoy`, no del reloj del celular. | |
| Montos | `number` en Bs (adelantos). En la ficha, `salarioBasico` es `Decimal` y llega como **texto** (`"5700"`). | |

### 0.5 Errores

No hay filtro global: es el formato de NestJS.

```json
{ "statusCode": 400, "message": "El rango de fechas es invalido", "error": "Bad Request" }
```

| Código | Cuándo |
|---|---|
| 400 | Validación zod (se devuelve **solo el primer** `issue.message`), reglas de negocio, `:id` no numérico (`"Validation failed (numeric string is expected)"`) |
| 401 | `Sesion no iniciada` (sin cookie), `Sesion expirada`, `Email o contrasena incorrectos` |
| 403 | Falta el permiso del catálogo o la regla del servicio (`Solo el solicitante puede cancelar`, etc.) |
| 404 | No existe o no es visible para quien pregunta (algunos ajenos devuelven 404 a propósito para no revelar que existen). A veces `message` es solo `"Not Found"`. |
| 429 | `Demasiados intentos. Espera 15 minutos.` (login) |

`message` es texto en español para mostrar tal cual (la web hace `toast(e.error.message)`). No hay códigos de error estables: la app solo puede ramificar por `statusCode`.

### 0.6 Resumen: módulo → endpoints

| Módulo | Endpoints |
|---|---|
| Auth | `POST /auth/movil/login` (app), `POST /auth/login` (web), `GET /auth/me`, `POST /auth/logout`, `POST /auth/cambiar-password` |
| Marcar fuera de la oficina | `GET /celulares/mio`, `POST /celulares/mio/pedir`, `PUT\|DELETE /celulares/mio/push`, `POST /marcas-fuera`, `GET /marcas-fuera/mias`; jefe y RRHH: `GET /marcas-fuera`, `GET /marcas-fuera/resumen`, `GET /marcas-fuera/persona/:empleadoId`, `GET /marcas-fuera/:id/foto`, `POST /marcas-fuera/:id/aceptar\|rechazar`; RRHH: `GET /celulares`, `GET /celulares/personas`, `POST /celulares/personas/:empleadoId/habilitar`, `POST /celulares/:id/aprobar\|rechazar` |
| Inicio | `GET /agenda/resumen`, `GET /tareas/mias`, `POST /tareas`, `POST /tareas/:id/completar`, `GET /mi-asistencia`, `GET /permisos/mios`, `GET /anuncios`, `POST /anuncios/vistos`, `GET /agenda/cumpleanos`, `GET /notificaciones`, `GET /notificaciones/resumen`, `GET /documentos`, `GET /vacaciones/mias`, `GET /mi-ficha`, `GET /anuncios/destinos`; jefe: `GET /dashboard/metricas`, `GET /agenda/ausencias` |
| Mi asistencia | `GET /mi-asistencia`, `GET /mi-asistencia/dia` |
| Solicitudes | `GET /permisos/mios`, `GET /adelantos/mio`, `GET /permisos/cadena`, `GET /permisos/dias-habiles`, `GET /permisos/horas`, `GET /permisos/cumpleanos`, `GET /vacaciones/anticipacion`, `GET /vacaciones/previa`, `POST /permisos`, `POST /adelantos`, `GET /permisos/:id`, `POST /permisos/:id/mensajes`, `GET /adelantos/:id`, `POST /permisos/:id/cancelar`, `POST /adelantos/:id/cancelar`; bandeja: `GET /permisos/bandeja`, `GET /adelantos?estado=solicitado`, `POST /permisos/:id/visto-bueno`, `POST /permisos/:id/aprobar`, `POST /permisos/:id/rechazar`; RRHH: `GET /permisos/en-curso`, `POST /permisos/:id/confirmar`, `POST /permisos/:id/registrar` (la app no confirma ni registra: lo hace RRHH en la web); hoja firmada (ADR-100): `PUT /permisos/:id/hoja-firmada` (la app la envía como foto o PDF), `GET /permisos/:id/hoja-firmada`; documentos (ADR-109): `POST /hojas/enlace` y el navegador baja `GET /hojas/descarga/:token`; `POST /adelantos/:id/aprobar`, `POST /adelantos/:id/rechazar`, `GET /permisos/historial` |
| Horas extra (ADR-070) | `GET /horas-extra/dias?mes=`, `POST /horas-extra`, `GET /horas-extra/mias`, `GET /horas-extra/:id`, `POST /horas-extra/:id/cancelar`, `GET /horas-extra/reglas`; RRHH: `GET /horas-extra/bandeja`, `POST /horas-extra/:id/aprobar\|rechazar`; admin y RRHH: `PUT /horas-extra/reglas` |
| Vacaciones | `GET /vacaciones/mias`, `GET /vacaciones/:empleadoId` |
| Agenda | `GET /agenda`, `GET /agenda/resumen`, `GET /agenda/config`, `GET /agenda/cumpleanos`, `GET /agenda/ausencias`, `GET /agenda/usuarios`, `GET /eventos/:id`, `POST /eventos`, `POST /eventos/:id/respuesta`, `POST /eventos/:id/cancelar`, `GET /tareas/mias`, `POST /tareas`, `POST /tareas/:id/completar\|reabrir\|cancelar`, `GET /citas/agendas`, `GET /citas/agendas/:id/disponibilidad`, `POST /citas/agendas/:id/reservar` |
| Anuncios | `GET /anuncios`, `GET /anuncios/resumen`, `GET /anuncios/:id`, `GET /anuncios/fotos/:fotoId`, `POST /anuncios/vistos`, `POST /anuncios/:id/reaccion`, `GET /anuncios/:id/comentarios`, `POST /anuncios/:id/comentarios`, `DELETE /anuncios/:id/comentarios/:comentarioId`, `POST /anuncios/:id/agenda`, `DELETE /anuncios/:id` |
| Notificaciones | `GET /notificaciones`, `GET /notificaciones/resumen`, `POST /notificaciones/leidas` |
| Mi perfil | `GET /mi-ficha`, `PUT /mi-ficha`, `PUT /mi-ficha/foto`, `DELETE /mi-ficha/foto`, `GET /empleados/:id/foto`, `GET /mi-ficha/credencial/token`, `POST /accesos/validar`, `GET /mi-ficha/sueldo`, `GET /mi-ficha/finiquito`, `GET /empleados/:id/requisitos`, `POST /auth/cambiar-password` |

---

## 1. Auth

Archivos: `apps/api/src/auth/*`, `libs/shared/src/auth.ts`, `libs/shared/src/usuarios.ts`, `apps/web/src/app/core/auth.service.ts`.

| Método y ruta | Permiso | Cuerpo | Respuesta |
|---|---|---|---|
| `POST /auth/login` | público | `loginSchema` | `UsuarioSesion` + `Set-Cookie` |
| `POST /auth/movil/login` | público | `loginMovilSchema` (sección 0.2) | `{ token, expira, usuario, celular }`, sin cookie |
| `GET /auth/me` | sesión | — | `UsuarioSesion` |
| `POST /auth/logout` | sesión | `{}` | `{ ok: true }`; borra la sesión y la cookie |
| `POST /auth/cambiar-password` | sesión | `cambiarPasswordSchema` | `{ ok: true }` |

```ts
loginSchema = { email: string /* trim, minúsculas, email válido */, password: string /* min 1 */ }
cambiarPasswordSchema = { actual: string /* min 1 */, nueva: string /* 8..200 */ }

interface UsuarioSesion {
  id: number; empresaId: number; email: string;
  rol: 'trabajador' | 'jefe_area' | 'rrhh' | 'admin';
  nombreCompleto: string | null;
  empleadoId: number | null;   // null = cuenta sin ficha de empleado (staff): no tiene asistencia ni solicitudes propias
  canEditMarks: boolean;
  permisos: string[];          // permisos efectivos (sección 0.3)
}
```

Errores: login 400 `Email invalido` / `La contrasena es obligatoria`, 401 `Email o contrasena incorrectos`, 429 tras 5 fallos en 15 min (por IP + email, en memoria). Cambiar contraseña: 400 `La contrasena actual no es correcta`, 400 `La contrasena debe tener al menos 8 caracteres`. **Cambiar la contraseña cierra todas las demás sesiones** del usuario (también la del celular si se cambia desde la web).

---

## 2. Inicio

Archivos: `apps/web/src/app/features/inicio/inicio.ts`, `apps/api/src/dashboard/*`, `apps/api/src/agenda/agenda.service.ts`.

### 2.1 Lo que carga para todos

La web arranca con `GET /agenda/resumen` (para saber `hoy`) y después pide todo junto; cada pedido que falla se ignora (`.catch(() => [])`).

| Bloque | Pedido | Permiso | Respuesta (resumida) |
|---|---|---|---|
| Fecha y próximos eventos | `GET /agenda/resumen` | sesión | `{ hoy: string; tareasHoy: number; tareasVencidas: number; pendientesTotal: number; proximosEventos: Array<{ id; titulo; tipo; inicia; lugar: string\|null; todoElDia }> }` (eventos de los próximos 7 días, máx. 5) |
| Mis tareas | `GET /tareas/mias?estado=pendiente` | sesión | `TareaDto[]` (sección 6) |
| Nueva tarea rápida | `POST /tareas` `{ titulo }` | sesión | `TareaDto[]` (siempre un array) |
| Completar tarea | `POST /tareas/:id/completar` `{}` | asignado o creador | `TareaDto` |
| Mi día y la semana | `GET /mi-asistencia?desde=hoy&hasta=hoy+6` | sesión | `{ vinculado; empleado }` (sección 3). Hoy = el día con `fecha === hoy`. |
| Mis permisos (mini calendario) | `GET /permisos/mios` | sesión | `PermisoDto[]` (sección 4) |
| Tablón | `GET /anuncios?filtro=noLeidos&limite=6` y `GET /anuncios?filtro=todos&limite=6` | sesión | `AnuncioDto[]` (sección 7). Se unen, no leídos primero, máx. 6. |
| Visto | `POST /anuncios/vistos` `{ ids: [id] }` | sesión | `{ ok: true }` (cuando la tarjeta estuvo en pantalla) |
| Cumpleaños | `GET /agenda/cumpleanos?desde=hoy&hasta=hoy+60` | sesión | `AgendaItem[]` con `meta: { empleadoId; nombre; fotoUrl }`; la web muestra 3. Ve su área y su gente; `agenda.todos`, toda la empresa. |
| Pendiente de mí | `GET /notificaciones` y `GET /notificaciones/resumen` | sesión | sección 8; la web muestra las 5 no leídas |
| Documentos | `GET /documentos` | sesión | `DocumentoDto[]`: `{ id; titulo; descripcion; categoria: 'manual'\|'politica'\|'formulario'\|'otro'; nombreArchivo; mime; tamano; ... }`. Archivo: `GET /documentos/:id/archivo[?descargar=1]` (PDF) |
| Saldo de vacaciones | `GET /vacaciones/mias` | sesión | sección 5. Tarjeta (ADR-106, la cuenta del ERP): el número es `saldo`; aparte, `totalDias` (lo que queda de los días activos), `adelanto` (prestados o anticipo), `proporcionalEnCurso` (duodécimas, no activas; solo con `saldoVisible`) y la activación (`enCurso.hasta`, `enCurso.ganados`). Días activos = `saldo + tomados + tomadosPrevios`. Sin `vacaciones.activos`, la tarjeta va sin número ni barra: "El saldo lo informa RR.HH." Sin `vacaciones.ver` (ADR-110) llega `{ vinculado: false, visible: false }` y no va ninguna tarjeta de vacaciones (desde la 2.12; la 2.11 esconde solo la del Inicio). |
| Mi lugar | `GET /mi-ficha` | sesión | usa `ficha.cargo`, `area`, `sucursal.codigo`, `jefeDirecto`, `aprueba` (sección 9) |
| Botón "Publicar" | `GET /anuncios/destinos` | sesión | `{ empresa: boolean; areas: Array<{ id; nombre }> }`; puede publicar si `empresa \|\| areas.length > 0` |

### 2.2 "Estado de mi equipo" (jefe, RRHH, admin)

Se muestra si `permisos` incluye `reportes.ver`.

**`GET /dashboard/metricas?dia=YYYY-MM-DD[&sucursalId=&dispositivoId=]`** · permiso `reportes.ver` · 400 `Dia invalido (YYYY-MM-DD)`.

```ts
// Lo que usa el Inicio (la respuesta trae además ayer, porSucursal, porArea, tendencia, ranking, horas, equiposAlerta...)
{
  hoy: { presentes; sinMarcar; conPermiso; ausentes; retrasos; minutosRetraso; horasExtra: number };
  sinMarcarHoy: Array<{ nombre; sucursal; area: string | null; fotoUrl: string | null }>;   // "Sin marcar"
  trabajandoHoy: {                         // según dónde marcó la primera marca del día
    enSuOficina: PersonaTrabajando[]; enOtraSucursal: PersonaTrabajando[];
    fueraDeOficina: PersonaTrabajando[];   // origen 'movil' (nada lo genera todavía)
    aMano: PersonaTrabajando[];            // cargada a mano por RRHH
  };
  retrasosHoy: Array<{ nombre; sucursal; minutos: number }>;
  permisosPendientes: number;
}
interface PersonaTrabajando { nombre: string; sucursal: string; marcoEn: string | null; entrada: string | null /* HH:MM */; fotoUrl: string | null }
```

**Ojo:** esta métrica es de **toda la empresa** (o de la sucursal del filtro), no de la gente a cargo del jefe. Ver Huecos.

**Ausencias hoy:** `GET /agenda/ausencias?desde=hoy&hasta=hoy` (se pide si tiene `agenda.equipo` o `agenda.todos`; sin ellos devuelve `[]`). Ítems con `meta: { permisoId; empleadoId; nombre; cargo; fotoUrl; area; tipoPermiso; tipoEtiqueta; desde; hasta; medioDia; motivo }`. Este sí se limita a la gente a cargo (cadena de mando); `agenda.todos` ve a todos.

---

## 3. Mi asistencia

Archivos: `apps/api/src/permisos/permisos.controller.ts` (`GET mi-asistencia`), `apps/api/src/marcas/mi-dia.controller.ts`, `apps/api/src/reportes/reportes.service.ts`, `apps/web/src/app/features/mi-asistencia/*`.

| Método y ruta | Permiso | Parámetros | Respuesta |
|---|---|---|---|
| `GET /mi-asistencia` | sesión (lo propio) | `desde`, `hasta` (`YYYY-MM-DD`, `desde <= hasta`) | `{ vinculado: false; empleado: null; desdeVisible: null }` o `{ vinculado: true; empleado: EmpleadoReporte \| null; desdeVisible: string \| null }`. **Sin `asistencia.historial` (ADR-076)** `desdeVisible` es el 1 del mes en curso (zona horaria de la empresa): `desde` se recorta a esa fecha y un rango entero anterior vuelve con `empleado: null`. La app apaga la flecha "Mes anterior" sin el permiso. |
| `GET /mi-asistencia/dia` | sesión (lo propio) | `fecha` | `MiDiaDto` (sin empleado: `{ marcas: [], cambios: [] }`). Un día anterior a `desdeVisible`: 403 `Los días de meses anteriores los ve RR.HH.` |

La web pide **un mes por vez** (`desde = AAAA-MM-01`, `hasta = último día`) y además el mes anterior para comparar. No hay tope de rango en la API. Errores: 400 `Rango de fechas invalido` / `Fecha invalida`.

```ts
interface EmpleadoReporte {
  empleadoId; pin; nombre; sucursal: string; sucursalColor; area: string | null; areaColor; fotoUrl: string | null;
  observaciones: string | null;
  dias: DiaReporte[];
  resumen: { diasLaborables; diasConMarca; faltas; permisosDias; horasTrabajadas; retrasoCantidad; retrasoMinutos;
             salidaTempranoCantidad; salidaTempranoMinutos; almuerzoExcesoMinutos; horasFaltantes;
             extrasLaborables; extrasFestivos; extrasFestivosPonderados; diasRevisar: number };
}
interface DiaReporte {
  fecha: string; turnoNombre: string | null; laborable: boolean; feriadoNombre: string | null;
  permiso: boolean; permisoTipo: string | null; permisoId: number | null;   // para abrir /permisos/:id
  nMarcas: number;
  asignaciones: Array<{ rol: 'entrada_jornada' | 'salida_descanso' | 'entrada_descanso' | 'salida_jornada';
                        esperado: string /* HH:MM */; marca: string | null /* HH:MM */ }>;
  huerfanas: string[];   // marcas que no encajaron en ningún evento esperado
  retrasoMin; saleTempranoMin; saleTempranoAlmuerzoMin; regresoTardeAlmuerzoMin: number;
  horasTrabajadas; horasEsperadas; horasFaltantes; extrasHoras: number;
  revisar: boolean;
}
interface MiDiaDto {
  marcas: Array<{ id: number; hora: string /* HH:MM:SS */; origen: 'biometrico' | 'manual' | 'api' | 'movil';
                  motivo: string | null; equipo: string | null; sucursal: string | null; agregadaPor: string | null }>;
  cambios: Array<{ cuando: string; quien: string | null; accion: 'agrego' | 'borro'; hora: string; motivo: string | null }>;
}
```

---

## 4. Solicitudes (permisos, vacaciones, anticipos, préstamos y horas extra)

Archivos: `apps/api/src/permisos/*`, `apps/api/src/adelantos/*`, `apps/api/src/vacaciones/*`, `apps/api/src/horas-extra/*`, `apps/web/src/app/features/permisos/*` (`permisos.ts`, `permiso-nuevo.ts`, `permiso-detalle.ts`, `adelanto-detalle.ts`, `permiso-modelo.ts`, `adelanto-vista.ts`, `hora-extra-vista.ts`, `calificacion.ts`).

### 4.1 Mis solicitudes

La web junta dos listas, ordena por `creado` desc y agrupa: En trámite (`solicitado`), Aprobadas (`aprobado_jefe`, que ya vale, y `aprobado`, registrado), Rechazadas, Canceladas.

| Método y ruta | Permiso | Respuesta |
|---|---|---|
| `GET /permisos/mios` | sesión | `PermisoDto[]`, últimos 50, `id` desc. Sin empleado: `[]`. |
| `GET /adelantos/mio` | sesión | `MioDinero` (`.adelantos`: últimos 50) |
| `GET /permisos/cadena[?empleadoId=]` | sesión | `CadenaDto`: a quién le llega (para "Con <jefe>") |

```ts
interface PermisoDto {
  id: number;
  tipo: 'permiso' | 'vacacion' | 'permiso_goce' | 'permiso_sin_goce' | 'licencia_medica' | 'a_cuenta_vacacion' | 'compensacion' | 'otro';
  tipoPedido: 'permiso' | 'vacacion' | null;   // lo que pidió la persona antes de que RRHH calificara
  pista: 'salud' | 'tramite' | 'familiar' | 'personal' | null;
  fechaDesde: string; fechaHasta: string; medioDia: boolean;   // fechas @db.Date
  mitad: 'manana' | 'tarde' | null;            // medio día (ADR-096); null en los de antes: cubren el día entero
  horaDesde: string | null; horaHasta: string | null;   // permiso por horas (ADR-096), 'HH:MM', un solo día
  minutos: number | null;                      // los del horario que cubren las horas, sin el almuerzo
  diasHabiles: number | null;                  // todos los tipos (ADR-085); 0 en un permiso por horas
  motivo: string;
  estado: 'solicitado' | 'aprobado_jefe' | 'aprobado' | 'rechazado' | 'cancelado';
  etapaRechazo: 'visto_bueno' | 'jefe' | 'rrhh' | null; rechazoMotivo: string | null;
  creado: string; aprobadoJefeEn: string | null; aprobadoRrhhEn: string | null;
  aprobadorUsuarioIds: number[];               // vacío = sin etapa 1: va directo a RRHH
  tieneJefe: boolean;                          // = aprobadorUsuarioIds.length > 0
  vistoBuenoUsuarioIds: number[];              // ADR-097: quienes dan el visto bueno de la sede; vacío = no lleva
  vistoBuenoVia: string | null;                // el cargo que lo da: "Encargado Operativo de Sucursal"
  vistoBuenoEn: string | null; vistoBuenoPor: { nombreCompleto; email } | null;   // quien lo dio (o lo negó)
  vistoBueno: 'pendiente' | 'dado' | 'negado' | null; // lo calcula la API: espera el visto bueno, ya lo tiene, se lo negaron, o no lleva
  empleado: { id; nombre; pin; areaId: number | null; sucursal: { codigo; nombre } };
  solicitadoPor: { nombreCompleto: string | null; email: string };
  aprobadoJefePor: { nombreCompleto; email } | null; aprobadoRrhhPor: { nombreCompleto; email } | null;
}
interface MioDinero {
  puedePedir: boolean;            // adelantos.pedir || prestamos.pedir
  cuotasMaximas: number;          // 12 con prestamos.pedir; 1 si solo anticipos
  soloPrestamos: boolean;         // no tiene adelantos.pedir
  limite: { puede: boolean; motivo: string | null; desde: string | null; disponible: number; debe: number; enTramite: number } | null;
  adelantos: AdelantoDto[];
  sinEmpleado: boolean;
}
interface AdelantoDto {
  id: number; empleado: { id; nombre; area: string | null; sucursal: string };
  monto: number; cuotas: number /* 1 = anticipo; 2+ = préstamo */; cuota: number; ultima: number;
  motivo: string;
  estado: 'solicitado' | 'aprobado' | 'pagado' | 'descontado' | 'rechazado' | 'cancelado' | 'anulado';
  estadoTexto: string; creado: string;
  resueltoPor: string | null; resueltoEn: string | null; rechazoMotivo: string | null;
  devuelto: number; pagadoEn: string | null; descontadoEn: string | null;
  erp: { documento: string | null; estado: string | null; envio: 'pendiente' | 'error' | 'enviado'; error: string | null } | null;
}
interface CadenaDto {
  empleado: { id; nombre } | null; area: { id; nombre; color } | null;
  jefes: Array<{ id: number; nombreCompleto: string | null; email: string; esSuplente: boolean; cargo?: string }>;
  etapa: string | null;           // "Encargado de Almacen" o "Jefe de <area>"
  apruebaVia: { id; nombre } | null;
  rrhh: Array<{ nombreCompleto: string | null; email: string }>;
}
```

### 4.2 Nueva solicitud

"¿Qué necesitas?": `permiso`, `vacacion`, `anticipo` (si tiene `adelantos.pedir`), `prestamo` (si tiene `prestamos.pedir`).

**Permiso o vacación → `POST /permisos`** · sesión · respuesta: el permiso creado (`PermisoDto` sin `diasHabiles`/`tieneJefe`); la web navega a `/permisos/:id`.

```ts
solicitudSchema = {
  tipo: 'permiso' | 'vacacion' /* la persona solo pide estos dos; los demás los pone RRHH */,
  pista?: 'salud' | 'tramite' | 'familiar' | 'personal'   // solo cuenta si tipo = 'permiso'
  fechaDesde: 'YYYY-MM-DD', fechaHasta: 'YYYY-MM-DD',
  medioDia?: boolean /* default false */,
  mitad?: 'manana' | 'tarde'   // con medioDia y un solo día (ADR-096); las versiones viejas no la mandan
  horaDesde?: 'HH:MM', horaHasta?: 'HH:MM'   // permiso por horas: las dos juntas, un solo día, nunca vacación
  motivo: string /* trim, min 3 */,
  // solo RRHH (permisos.gestionar) registrando por otro: empleadoId, documento, documentoDetalle (max 200)
}
```

Errores 400: `Tu cuenta no esta vinculada a un empleado...`, `El rango de fechas es invalido`, `Ya existe un permiso vigente o en tramite para esas fechas`, `Pide un permiso o una vacación: si es con goce...` (si manda otro tipo), y para vacaciones los `bloqueos` de la previa unidos en un texto (saldo insuficiente, sin días hábiles, anticipación, sin fecha de ingreso). Por horas (ADR-096): `Elige medio día o unas horas, no las dos`, `Un permiso por horas es de un solo día`, `Las vacaciones no se piden por horas...`, `La hora de vuelta tiene que ser después...`, `Ese día es feriado (...)` / `Ese día no se trabaja según el horario...`, `Esas horas quedan fuera del horario de ese día (...)`, `Esas horas cubren todo el horario de ese día (...): pide el día entero`, `Un permiso por horas es de hasta 8 horas...`. Al crear: si el cargo lleva visto bueno y hay quien lo dé, avisa solo a esa persona (`permiso_visto_bueno`) y el jefe recibe el aviso recién con el visto bueno; si no, si hay etapa 1 avisa a los jefes (`permiso_pendiente`) y si no, a RRHH (`permiso_pendiente_rrhh`). Si hay visto bueno o jefe, RRHH recibe además `permiso_en_curso` para saber lo que viene (ADR-099). Los avisos de RRHH van solo a quien tiene el rol `rrhh` (si no hay nadie, a los admin). `GET /permisos/cadena` trae además `vistoBueno: { etapa, personas } | null` para mostrarlo antes de enviar.

**Vacación: antes de enviar**

| Método y ruta | Permiso | Parámetros | Respuesta |
|---|---|---|---|
| `GET /vacaciones/anticipacion` | sesión | `empleadoId` solo para `vacaciones.gestionar` | `{ diasHabiles: number; desde: string \| null }`: lo más pronto que se puede salir. La web deja en gris (no elegibles) los días `< desde`. |
| `GET /vacaciones/previa` | sesión | `tipo` (`vacacion`), `desde`, `hasta`, `medioDia` (`'1'`/`'0'`); opcional `excluirId` (una solicitud que ya existe: no se cuenta "en trámite" además de pedirse) | `PreviaDto` |
| `GET /vacaciones/mias` | sesión | — | saldo para la tarjeta (`resumen.saldo`) |
| `GET /agenda/ausencias?desde&hasta` | sesión | mes visible | ausencias de la gente (solo jefe/RRHH; trabajador `[]`) para pintar el calendario |

```ts
type PreviaDto = { aplica: false } | {
  aplica: true; diasHabiles: number; solapamientos: string[] /* otros del área de vacación esas fechas: aviso */;
  dias: number; saldoActual?: number; enTramite?: number; saldoDespues?: number;   // los tres con vacaciones.activos o vacaciones.saldo (ADR-106)
  periodo: number; diasMediaJornadaDespues: number;
  bloqueos: string[];   // si hay alguno, la web no deja enviar y la API devuelve 400
  avisos: string[];     // se puede enviar; RRHH los ve
}
```

La API guarda **un rango** (`fechaDesde`–`fechaHasta`), no días sueltos. Con un solo día, `medioDia` con su `mitad` o `horaDesde`/`horaHasta` (ADR-096).

**Unas horas: antes de enviar (ADR-096)**

| Método y ruta | Permiso | Respuesta |
|---|---|---|
| `GET /permisos/horas?fecha=AAAA-MM-DD[&desde=HH:MM&hasta=HH:MM][&empleadoId=]` | sesión (`empleadoId` solo con `permisos.gestionar`) | `{ fecha; turno: string \| null; feriado: string \| null; bloques: Array<{ inicio: 'HH:MM'; fin: 'HH:MM' }>; total: number /* minutos del horario */; minutos: number \| null /* los que cubren desde–hasta */ }` |
| `GET /permisos/cumpleanos[?empleadoId=]` | sesión (`empleadoId` solo con `permisos.gestionar`) | Medio día de cumpleaños (ADR-128): `{ conFecha: boolean; abierta: boolean; cumple, desde, hasta: 'AAAA-MM-DD' \| null; pedido: { id; fecha; estado; mitad } \| null }`. La ventana va del lunes de la semana del cumpleaños a 30 días después; con `abierta` y sin `pedido`, la app ofrece «Medio día de cumpleaños» (`POST /permisos` con `tipo: 'cumpleanos'`, `medioDia: true`, `mitad`) |

Con `desde` y `hasta`, `minutos` son los del horario que caen dentro, sin el almuerzo (lo mismo que guarda la API). Sin bloques, ese día no se trabaja. La app y la web muestran "Son 2 h 30 min de tu horario" y el horario del día; para medio día, la mañana es el primer bloque y la tarde, del segundo al final.

**Anticipo o préstamo → `POST /adelantos`** · permiso `adelantos.pedir` (cuotas = 1) o `prestamos.pedir` (cuotas > 1), revisado en el servicio · antes: `GET /adelantos/mio` para `limite.disponible`, `cuotasMaximas` y `limite.motivo`.

```ts
pedidoSchema = { monto: number /* > 0, <= 1_000_000 */, motivo: string /* 3..500 */, cuotas?: number /* int 1..12, default 1 */ }
```

Respuesta: `AdelantoDto`; la web navega a `/permisos/adelantos/:id`. Errores: 403 `Todavía no tienes habilitado pedir adelantos` / `...préstamos en cuotas`; 400 `Puedes pedir hasta Bs X`, `Se puede pedir desde los 90 días de trabajo: desde el DD/MM/AAAA`, sin sueldo, sin saldo, `Tu cuenta no está vinculada a un empleado`. Avisa a quienes tienen `adelantos.aprobar` (`adelanto_pendiente`).

#### Días hábiles del rango (ADR-085)

| Método y ruta | Permiso | Respuesta |
|---|---|---|
| `GET /permisos/dias-habiles?desde=AAAA-MM-DD&hasta=AAAA-MM-DD[&empleadoId=]` | sesión (`empleadoId` solo con `permisos.gestionar`) | `{ diasHabiles: number; noLaborables: string[] }` |

`diasHabiles` son los días del rango que la persona debía trabajar según su
horario, sin feriados (lo mismo que descuenta una vacación y lo que dice
`PermisoDto.diasHabiles`, que ahora viene para todos los tipos). `noLaborables`
son las fechas del rango que no cuentan: domingos, días libres del horario y
feriados; la app las carga una vez (desde hoy hasta donde llega el calendario)
para pintarlas en gris y contar localmente. Sin este endpoint (servidor
viejo), la app cuenta de lunes a sábado.

### 4.3 Detalle

**`GET /permisos/:id`** · ve: el empleado, quien lo pidió, los aprobadores anotados, la cadena de mando de arriba (con `permisos.aprobar`) y `permisos.gestionar` · 404 si no existe, 403 `Este permiso no es tuyo ni de tu area`.

```ts
interface PermisoDetalleDto extends PermisoDto {
  empresa: { nombre: string } | null;
  puedoAprobarEtapa1: boolean;                 // false mientras espera el visto bueno
  puedoDarVistoBueno: boolean;                 // le toca dar el visto bueno (o es RRHH y lo destraba)
  mensajes: Array<{ id; cuerpo; creado; usuario: { nombreCompleto; email; rol } }>;
  correcciones: Array<{ id; cuando; por: { nombreCompleto; email } | null; razon: string;
                        cambios: Array<{ campo: string; antes: unknown; despues: unknown }> }>;
  cadena: { area; jefes; etapa: string | null; apruebaVia: null; rrhh;
            vistoBueno: { etapa: string | null; personas: Array<{ id; nombreCompleto; email }> } | null };
  // ADR-109: el recorrido como lo muestra la web y lo que sigue para quien lo pidió.
  recorrido: Array<{ clave: 'enviada' | 'visto' | 'jefe' | 'rrhh' | 'hoja' | 'registro' | 'cancelado';
                     titulo: string; quien: string | null /* nombres con " · " */; cuando: string | null;
                     estado: 'hecho' | 'actual' | 'pendiente' | 'cortado'; detalle: string | null }>;
  siguiente: Siguiente;
}

// ADR-109: también va en cada fila de GET /permisos/mios.
interface Siguiente {
  clave: 'visto' | 'jefe' | 'rrhh' | 'hoja' | 'registro' | 'listo' | 'rechazado' | 'cancelado';
  texto: string;   // "Espera la aprobación de María López (Jefe de Comercial)."
  tuyo: boolean;   // le toca a quien lo pidió: descargar la hoja, firmarla y enviarla
}
```

`POST /permisos/:id/mensajes` `{ cuerpo: string /* 1..4000 */ }` → 201 con el mensaje. Mismas reglas de acceso que el detalle.

**`GET /adelantos/:id`** · ve: quien lo pidió, `adelantos.ver` o `adelantos.aprobar`; ajeno → 404 `Solicitud no encontrada`. Si ya está en el ERP, **consulta el ERP en el momento** (puede tardar).

```ts
interface DetalleAdelanto extends AdelantoDto {
  debe: number | null;                         // solo para RRHH/admin
  limite: { entra: boolean; motivo: string | null; tope?: number; disponible?: number } | null;  // tope/disponible solo con sueldos.ver
  descuentos: Array<{ mes: string; monto: number; documento: string | null; estado: string }>;
  cuenta: { filas: Array<{ tipo: 'pago' | 'cuota_mandada' | 'cuota_descontada' | 'devolucion' | 'cuota_fuera';
                           fecha; monto; mes: string | null; documento: string | null; detalle: string | null; efecto; saldo: number }>;
            pagado; descontado; devueltoEnCaja; programado; debe: number; cuadra: boolean };
  puede: { aprobar; rechazar; cancelar; marcarPagado; marcarDescontado: boolean };   // usar estas banderas para los botones
}
```

### 4.3.1 Documentos para descargar (ADR-109)

El navegador del celular no tiene la sesión de la app: la app pide un enlace y lo abre.

- **`POST /hojas/enlace`** `{ documento: 'hoja_permiso' | 'hoja_firmada' | 'carta_adelanto' | 'carta_firmada', id: number }` · sesión · mismas reglas de acceso que `GET /permisos/:id` (las hojas) y `GET /adelantos/:id` (las cartas) → `{ ruta: '/hojas/descarga/<token>', nombre: 'solicitud-permiso-000123.pdf', vence: ISO }`. Arma el archivo en el momento: la hoja RR.HH.-F-01 y la carta en PDF (pdfmake), o lo firmado que se subió.
- **`GET /hojas/descarga/:token`** · **sin sesión** · el archivo con `Content-Disposition: attachment`, durante 5 minutos; vencido o desconocido → 410 con una página que dice que vuelva a tocar «Descargar». Los enlaces viven en memoria del proceso de la API.
- **`GET /hojas/archivo/:documento/:id`** (`hoja-permiso`, `hoja-firmada`, `carta-adelanto`, `carta-firmada`) · sesión · el mismo archivo directo, para la web (`?descargar=1` para guardarlo).

`PUT /permisos/:id/hoja-firmada` acepta foto o PDF de hasta 5 MB; la app 2.11 también deja elegir el PDF.

### 4.4 Cancelar

| Método y ruta | Quién | Regla | Respuesta |
|---|---|---|---|
| `POST /permisos/:id/cancelar` `{}` | solo quien lo solicitó (403 `Solo el solicitante puede cancelar`) | Solo en `solicitado` y `aprobado_jefe` (también confirmado); en `aprobado_jefe` ya valía y avisa `permiso_anulado`. 400 `El permiso ya esta cerrado` si está rechazado o cancelado; 400 `Ya está registrado: si no lo vas a usar, avísale a RR.HH.` si está `aprobado` (ya fue al ERP, la planilla y el saldo); 400 `Esta solicitud ya fue resuelta` si RRHH lo registró en ese momento. | permiso |
| `POST /adelantos/:id/cancelar` `{}` | solo el empleado (403 `Solo quien lo pidió puede cancelarlo`) | 400 si no está `solicitado` | `AdelantoDto` |

### 4.5 Bandeja de aprobación (jefe y RRHH)

En la app, tocar una tarjeta de "Por aprobar" (o "Ver el detalle") abre el detalle con `GET /permisos/:id` (sección 4.3): quién pide, fechas, días hábiles, pasos, motivo entero y mensajes, con Rechazar y Aprobar al pie (ADR-085).

La web muestra la pestaña si `rol !== 'trabajador'`, tiene `adelantos.aprobar` o la bandeja trae algo: quien coordina una sede da visto buenos sin ser jefe (ADR-097), así que la bandeja se pide siempre. La app igual (`esJefe` o bandeja con algo). El contador de la campana es `GET /notificaciones/resumen` → `bandeja` (solo permisos).

| Método y ruta | Permiso | Respuesta |
|---|---|---|
| `GET /permisos/bandeja` | sesión (alcance en el servicio) | `PermisoDto[]`, `id` asc. Sin `permisos.gestionar`: los `solicitado` donde está anotado como aprobador (ya con el visto bueno, si lo lleva) y los que esperan **su** visto bueno. Del rol de RRHH (el que recibe sus avisos; los admin solo si nadie tiene el rol RRHH, desde 2026-11-02): los `aprobado_jefe`, los `solicitado` sin etapa 1 y los suyos de etapa 1 (ya con el visto bueno), y los visto buenos suyos; nunca los permisos propios. Un admin ve lo mismo que un jefe (lo suyo de etapa 1 y sus visto buenos) y actúa en lo de RRHH desde el permiso (no los puede confirmar ni registrar). Lo que espera el visto bueno de otro no aparece en ninguna bandeja. Lo confirmado sin hoja firmada viene en la bandeja pero no suma en `GET /notificaciones/resumen`; la web lo muestra aparte ("Esperan la hoja firmada") y la app no lo cuenta en "Por aprobar". |
| `GET /adelantos?estado=solicitado` | `adelantos.ver` o `adelantos.aprobar` (si no, 403) | Hasta 300, `id` desc; antes refresca lo del ERP. `AdelantoDto[]` + `debe`, `limite: 'dentro' \| 'pasa' \| null`, `motivoLimite`, y `tope`/`disponible` solo con `sueldos.ver`. La web saca de la lista el propio (`empleado.id === usuario.empleadoId`). |
| `GET /permisos/historial` | sesión; alcance: `permisos.gestionar` todo, `permisos.aprobar` su gente + lo que aprobó + lo propio, el resto lo propio; todos, además, los que les tocó para el visto bueno | filtros opcionales `eje` (`permiso\|solicitud\|aprobacion`), `desde`, `hasta`, `estado`, `tipo`, `empleadoId`, `areaId`, `q` (máx. 120). Hasta 500. `PermisoDto` + `mensajes`, `horasHastaJefe`, `horasHastaRrhh`, `horasTotal`. |

**Visto bueno: `POST /permisos/:id/visto-bueno`** `{}` (ADR-097) · lo da solo quien quedó anotado en `vistoBuenoUsuarioIds`; RRHH no lo da por otro (ADR-099). Otro → 403 `El visto bueno lo da <cargo>`; nadie da el visto bueno a su propio permiso (403); fuera de su línea → 404; si no espera visto bueno → 400 `Esta solicitud no espera visto bueno`. Sigue `solicitado` con `vistoBuenoEn`; avisa al jefe (`permiso_pendiente`, o a RRHH si no hay jefe) y al solicitante (`permiso_avanza`). Mientras espera, `aprobar` responde 400 `Falta el visto bueno (...): sin él no avanza`.

**Aprobar permiso (el jefe): `POST /permisos/:id/aprobar`** `{}` (ADR-099)

| Estado | Quién | Resultado |
|---|---|---|
| `solicitado` con etapa 1 | aprobador anotado, o alguien más arriba en la cadena de mando (RRHH no aprueba por el jefe) | pasa a `aprobado_jefe`: **desde ahí vale** en la asistencia, el calendario y "de vacaciones hoy". Avisa al solicitante (`permiso_aprobado`), a RRHH (`permiso_pendiente_rrhh`, por confirmar) y al área de su cargo y la lista fija (`permiso_aviso`) |
| `solicitado` sin etapa 1 | — | 400 `No tiene jefe que lo apruebe: lo confirma RR.HH. (Confirmar)` |
| `aprobado_jefe` | — | 400 `Ya está aprobado y vale: falta que RR.HH. lo confirme` (o `...y confirmado: falta la hoja firmada y que RR.HH. lo registre`); la app de RRHH no llega acá: dice que se hace en la web |

**Confirmar (RRHH): `POST /permisos/:id/confirmar`** `{ calificacion?: 'permiso_goce' | 'permiso_sin_goce' | 'licencia_medica' | 'a_cuenta_vacacion' | 'compensacion' | 'otro' }` (ADR-100; `compensacion` desde ADR-107: por un buen trabajo, se paga normal, también por horas) · solo `permisos.gestionar`, nunca el suyo. Solo con el flujo completo: `aprobado_jefe`, o `solicitado` sin etapa 1 y sin visto bueno pendiente (ahí confirmar **es** la aprobación: pasa a `aprobado_jefe` y vale). En curso → 400 `Todavía está en curso: ...`; ya confirmado → 400 `Ya está confirmado: falta la hoja firmada y registrarlo`. Deja `confirmadoEn`/`confirmadoPor` (el estado sigue `aprobado_jefe`) y avisa al solicitante `permiso_confirmado` ("Firma tu hoja"); sin etapa 1, también `permiso_aviso`. La calificación se pide acá (antes, al registrar): la hoja que se firma ya sale con el tipo final.

**Hoja firmada: `PUT /permisos/:id/hoja-firmada`** `{ mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf', base64, nombre? }` (ADR-100) · quien pidió el permiso (o el empleado), o RRHH si la escaneó; solo `aprobado_jefe` confirmado (antes → 400 `La hoja se imprime y se envía cuando RR.HH. confirma el permiso`; registrado → 400 `Ya está registrado: la hoja quedó archivada`). Hasta 5 MB decodificados (400 `La hoja puede pesar hasta 5 MB`); otro tipo → 400 `La hoja tiene que ser una foto (JPG, PNG o WebP) o un PDF`. Reemplaza la anterior. `nombre` es el del archivo de la persona: se guarda recortado y con la extensión de lo que se guarda (una foto que la web pasó a JPG queda `.jpg`). Si en ese momento RRHH lo registra o lo rechaza → 400 `Esta solicitud ya fue resuelta` (no se pisa la hoja archivada). Si la envía el solicitante, avisa a RRHH `permiso_hoja_firmada`. Devuelve el permiso. La app manda la foto achicada (1600 px, calidad 80); la web achica las fotos igual y manda los PDF tal cual. **Ojo con nginx:** el cuerpo va en base64 (un 33 % más), así que `client_max_body_size` tiene que pasar de 1 MB.

**Ver la hoja: `GET /permisos/:id/hoja-firmada[?descargar=1]`** · los bytes con su `Content-Type`; para quien ve el hilo del permiso (el solicitante, su cadena, RRHH); otro → 403; sin hoja → 404.

**Registrar (RRHH): `POST /permisos/:id/registrar`** `{ hojaFirmada?: boolean }` (ADR-099, ADR-100) · solo `permisos.gestionar`, nunca el suyo. Solo lo confirmado (sin confirmar → 400 `Primero confírmalo: ...`). Con la hoja que envió el solicitante, o con `hojaFirmada: true` si la tiene en papel (sin ninguna → 400 `Falta la hoja de permiso firmada: que la envíe el solicitante, o marca que la tienes en papel`). Pasa a `aprobado` (registrado): recién ahí va al ERP, a la planilla y al saldo. Avisa `permiso_registrado`. `calificacion` ya no va acá: si llega, se ignora.

El permiso trae además `confirmadoEn`, `confirmadoPor` y `hojaFirmada: { subido, mime, nombreArchivo, tamano, subidoPor } | null` (sin los bytes), y el detalle `puedoConfirmar`, `puedoRegistrar`, `puedoEnviarHoja` y `aprobadoJefeCargo` (el cargo de quien resolvió la etapa del jefe cuando no era el anotado sino alguien más arriba en la cadena; si no, `null`): la hoja impresa y el camino lo usan en lugar del cargo del jefe directo.

**En curso (RRHH): `GET /permisos/en-curso`** · `PermisoDto[]` de lo que espera el visto bueno o al jefe, para verlo; no se resuelve. Solo para el rol de RRHH (el que recibe sus avisos; los admin solo si nadie tiene el rol RRHH); a los demás, vacío.

Calificación (mismo criterio que la web, `calificacion.ts`): se pide al confirmar (`estado === 'aprobado_jefe' \|\| aprobadorUsuarioIds.length === 0`) y `tipo !== 'vacacion'`. Es **obligatoria si `tipo === 'permiso'`** (400 `Califica el permiso antes de confirmarlo...`). En una vacación no se manda (400 `Una vacación no se califica...`). `a_cuenta_vacacion` revisa el saldo (400 con los bloqueos) y no va en un permiso por horas (400 `Un permiso por horas no va a cuenta de vacación...`; la app no la ofrece). Fuera de su línea → 404; otro estado → 400 `El permiso esta en estado X`.

**Rechazar permiso: `POST /permisos/:id/rechazar`** `{ motivo: string /* trim, min 3 */ }` · mientras espera el visto bueno, lo rechaza quien lo da (`etapaRechazo: 'visto_bueno'`, con `vistoBuenoPor`); esperando al jefe, el jefe o alguien arriba en su cadena (`'jefe'`); con el flujo completo, RRHH al confirmar o al registrar (`'rrhh'`): deja de valer en la asistencia y el jefe que lo aprobó recibe `permiso_no_registrado`; si ya valía, quien dio el visto bueno y quienes recibieron `permiso_aviso` reciben `permiso_anulado`. Avisa `permiso_rechazado`.

**Anticipos y préstamos** (solo `adelantos.aprobar`, 403 `Los adelantos los aprueba RRHH`):

- `POST /adelantos/:id/aprobar` `{}` → `AdelantoDto`. 403 `No puedes aprobar tu propio adelanto`; 400 si ya se resolvió o si pasa el tope.
- `POST /adelantos/:id/rechazar` `{ motivo: string /* 3..500 */ }` → `AdelantoDto`.

### 4.6 Horas extra (ADR-070)

Se piden **por día, después de trabajarlo**, desde las marcas: la API dice qué días del mes tienen horas de más y cuántas se pueden pedir. Las aprueba solo RRHH (`permisos.gestionar`). Las aprobadas del mes van al ERP con "Mandar a la planilla" de Descuentos (no hay endpoint en la app para eso). La app muestra el tipo "Horas extra" solo con `horas_extra.pedir`.

| Método y ruta | Permiso | Respuesta |
|---|---|---|
| `GET /horas-extra/dias?mes=YYYY-MM` | sesión (vinculada a un empleado) | `MesHorasExtraDto`: los días del mes **con horas de más**, del más nuevo al más viejo, y las reglas. Sin `mes`: el mes en curso. |
| `POST /horas-extra` | `horas_extra.pedir` | el pedido creado (`HoraExtraDto`). Avisa a RRHH (`hora_extra_pendiente`). |
| `GET /horas-extra/mias` | sesión | `HoraExtraDto[]`, últimos 50, `id` desc |
| `GET /horas-extra/:id` | el dueño o `permisos.gestionar` | `HoraExtraDto` (404 si no es suyo) |
| `POST /horas-extra/:id/cancelar` `{}` | el dueño, solo en `solicitada` | `HoraExtraDto` |
| `GET /horas-extra/reglas` | sesión | `ReglasHorasExtra` |
| `GET /horas-extra/bandeja?estado=&mes=` | `permisos.gestionar` | `HoraExtraDto[]` (por defecto las `solicitada`) |
| `POST /horas-extra/:id/aprobar` `{ horas?, nota? }` | `permisos.gestionar`, no las propias | `HoraExtraDto`. `horas` menor a lo pedido exige `nota`; más de lo pedido → 400. |
| `POST /horas-extra/:id/rechazar` `{ motivo /* 3..500 */ }` | `permisos.gestionar` | `HoraExtraDto` |
| `PUT /horas-extra/reglas` | `horas_extra.reglas` | `ReglasHorasExtra` |

```ts
pedidoSchema = {
  fecha: 'YYYY-MM-DD',          // un día del mes con horas de más, ya pasado y dentro del plazo
  horas?: number,               // > 0, <= lo pedible del día; sin `horas`, todo lo pedible. Se redondea hacia abajo al paso de las reglas
  motivo: string /* 3..500: qué hizo en esas horas */,
}
interface MesHorasExtraDto {
  mes: string; dias: DiaHoraExtraDto[]; reglas: ReglasHorasExtra;
  sueldo: number | null;        // haber básico con que se estima el monto (ficha, o el ERP)
}
interface DiaHoraExtraDto {
  fecha: string;
  tipo: 'laborable' | 'descanso' | 'feriado'; tipoTexto: string;
  factor: number;               // 2 = al doble; en feriado, el recargo del feriado
  horasTrabajadas: number;      // según las marcas
  horasMarcadas: number;        // de más respecto del horario (todo, en descanso o feriado)
  horasPedibles: number;        // con el mínimo, el redondeo hacia abajo y el tope del día
  montoEstimado: number | null; // por las horas pedibles; proporcional si se piden menos
  motivoNo: string | null;      // por qué no se puede pedir ("Menos de 30 minutos no cuentan", "Venció el plazo...", "Ya pedido, espera a RRHH"...)
  puedePedir: boolean;          // = motivoNo === null
  solicitud: HoraExtraDto | null;   // el pedido vigente de ese día, si lo hay
}
interface HoraExtraDto {
  id: number; empleadoId: number; empleado: { nombre; area: string | null; sucursal: string };
  fecha: string; tipo; tipoTexto; factor: number;
  horasMarcadas: number; horasPedidas: number; horasAprobadas: number | null;
  horas: number;                // las que valen: aprobadas si ya se resolvió, pedidas mientras espera
  motivo: string; nota: string | null;   // la nota de RRHH al aprobar menos
  estado: 'solicitada' | 'aprobada' | 'rechazada' | 'cancelada'; estadoTexto: string;
  rechazoMotivo: string | null; montoEstimado: number | null;
  solicitadoPor: string; resueltoPor: string | null; resueltoEn: string | null; creado: string;
  puede: { cancelar: boolean; aprobar: boolean; rechazar: boolean };   // usar estas banderas para los botones
}
interface ReglasHorasExtra {
  diasMes: number; horasDia: number;              // valor hora = básico / diasMes / horasDia (30 y 8)
  recargoExtra: number; recargoDescanso: number;  // % (100 = al doble)
  topeDiaHoras: number; topeAplicaFestivos: boolean;   // 2 h; por defecto sin tope en descanso y feriado
  minimoMin: number; redondeoMin: number; plazoDias: number;   // 30, 15, 30
}
```

Errores 400 al pedir: `Ese día no tiene horas de más`, `Menos de N minutos no cuentan`, `Venció el plazo de N días para pedirlo`, `Ese día todavía no llega`, `Ese día ya está pedido...`, `Puedes pedir hasta X h ese día`. Cómo lo usa la app: Nueva solicitud → Horas extra lista `dias` del mes elegido (flechas, no más allá del mes en curso), deja elegir solo `puedePedir`, propone `horasPedibles` en la casilla y manda `POST /horas-extra`. "Pedir el pago" en Asistencia abre lo mismo con `?tipo=horas_extra&fecha=`.

---

## 5. Vacaciones (lo de la persona)

Archivos: `apps/api/src/vacaciones/*`, `apps/web/src/app/features/vacaciones/vacaciones-modelo.ts`, `vacacion-kardex.ts`.

| Método y ruta | Permiso | Respuesta |
|---|---|---|
| `GET /vacaciones/mias` | sesión | `{ vinculado: false }`, `{ vinculado: false; visible: false }` sin `vacaciones.ver` (ADR-110: no va nada de sus vacaciones; `vinculado: false` para que la app 2.11 esconda la tarjeta del Inicio) o `{ vinculado: true; saldoVisible: true } & DetalleVacacionDto`. **Sin `vacaciones.saldo` (ADR-076):** `{ vinculado: true; saldoVisible: false; empleado; config; resumen: { fechaIngreso; antiguedad; gestiones; enCurso; tomados; tomadosPrevios; totalDias?; adelanto?; saldo? }; consumos; ajustes }` (solo los `tomada_previa`): sin duodécimas ni el libro. **Con `vacaciones.activos` (ADR-106)** llegan `totalDias`, `adelanto`, `saldo` y `enCurso.ganados`; sin ese permiso, la app muestra lo gozado y "El saldo lo informa RR.HH." |
| `GET /vacaciones/:empleadoId` | el propio, o `vacaciones.gestionar` (si no, 403 `Solo podes ver tus propias vacaciones`) | `DetalleVacacionDto` con `saldoVisible` (lo usa la hoja del kardex para imprimir); el propio sin `vacaciones.saldo`, la forma recortada de arriba |

```ts
interface DetalleVacacionDto {
  empleado: { id; pin; nombre; sucursal: { codigo; nombre }; area: { nombre; color } | null; fotoUrl; cargo };
  config: { diasHabiles: 'horario' | 'lunes_viernes'; permitirAdelanto; alertaGestiones; cruceAlCumplir; diasAnticipacion: number };
  resumen: {
    fechaIngreso: string | null; antiguedad: { anios; meses } | null;
    gestiones: GestionDto[]; enCurso: GestionDto | null;
    ganados; tomados; ajustes; tomadosPrevios; ajustesAFavor: number;
    saldo: number;               // el número grande (ADR-106): Total días − Prestados, negativo si tiene días prestados
    totalDias: number;           // Total días: lo que queda de los días activos, nunca negativo
    proporcionalEnCurso: number; // las duodécimas: no están activas
    saldoConDuodecimas: number;  // para el kardex y el acta, con su desglose
    gestionesSinTomar: number; adelanto: number;
    alertas: Array<'sin_fecha_ingreso' | 'acumulacion' | 'saldo_negativo' | 'primer_anio' | 'fraccionamiento' | 'medias_jornadas'>;
  };
  libro: { filas: Array<{ numero; desde; hasta; antiguedad; enCurso: boolean; generados; saldoAnterior; ajustes;
                          totalDisponible; gozados; saldo: number }>; corte: string; saldo: number };   // el kardex gestión por gestión
  consumos: Array<{ id; tipo: 'vacacion' | 'a_cuenta_vacacion'; desde; hasta; medioDia; motivo; aprobadoEn; aprobadoPor;
                    diasHabiles; dias; gestion: number | null; reincorporacion: string | null;
                    documento: string; documentoDetalle: string | null; colectiva: string | null }>;
  ajustes: Array<{ id; gestion; gestionLibro; dias; tipo: 'tomada_previa' | 'saldo_inicial' | 'correccion' | 'compensacion';
                   motivo; documento: string | null; creado; por: { nombreCompleto; email } }>;
}
```

Cuentas que hace la web, las mismas del ERP: gozados = `tomados + tomadosPrevios`; días activos = `saldo + gozados`; Total días = `totalDias`; prestados o anticipo = `adelanto`; duodécimas = `proporcionalEnCurso`.

---

## 6. Agenda

Archivos: `apps/api/src/agenda/*` (`agenda.controller.ts`, `agenda.service.ts`, `eventos.service.ts`, `tareas.service.ts`, `citas.controller.ts`), `apps/web/src/app/features/agenda/*`.

### 6.1 Lectura

| Método y ruta | Permiso | Parámetros | Respuesta |
|---|---|---|---|
| `GET /agenda` | sesión | `desde`, `hasta` | `AgendaItem[]`: mis tareas con fecha límite, eventos donde soy creador o invitado (series ya expandidas), feriados, mis permisos aprobados |
| `GET /agenda/resumen` | sesión | — | ver 2.1 |
| `GET /agenda/config` | sesión | — | `{ citas: boolean }` |
| `GET /agenda/cumpleanos` | sesión | `desde`, `hasta` (obligatorios) | `AgendaItem[]` tipo `cumple` |
| `GET /agenda/ausencias` | sesión; `[]` sin `agenda.equipo`/`agenda.todos` | `desde`, `hasta` | `AgendaItem[]` tipo `ausencia` |
| `GET /agenda/de/:usuarioId` | sesión | `desde`, `hasta` | la agenda de otro: detalle si corresponde, si no bloques `ocupado` |
| `GET /eventos/:id` | invitado o `eventos.ajenos` (403 `No estas invitado a este evento`; 404 si cancelado) | — | evento con `participantes[]`, `creadoPor`, `recordatorios: number[]`, `grupos`, `recurrencia`, `repeticion: string \| null` |
| `GET /tareas/mias` | sesión | `estado?` (`pendiente\|completada\|cancelada`; sin él, todas menos canceladas) | `TareaDto[]` |
| `GET /agenda/usuarios` | sesión | — | `Array<{ id; nombreCompleto; email }>` (selector de invitados) |

Errores: 400 `Rango de fechas invalido (YYYY-MM-DD)` / `Falta el rango (desde, hasta)`.

```ts
interface AgendaItem {
  id: string;   // 'tarea-12' | 'evento-3' | 'evento-3-2026-10-09' (ocurrencia) | 'cita-7' | 'feriado-5' | 'permiso-9' | 'ausencia-9' | 'cumple-4-2026'
  tipo: 'tarea' | 'evento' | 'cita' | 'feriado' | 'permiso' | 'ocupado' | 'ausencia' | 'cumple';
  titulo: string;
  fecha?: string; fechaFin?: string /* fin EXCLUSIVO en rangos de días */;   // tareas, feriados, permisos, ausencias, cumples
  inicia?: string; termina?: string;                                          // eventos y citas (ISO UTC)
  todoElDia: boolean; color: string; editable: boolean;
  meta: Record<string, unknown>;  // tarea: { tareaId, prioridad, estado }; evento: { eventoId, lugar, descripcion, anuncioId, [fechaOcurrencia, serie, puedeGestionar] }; permiso: { medioDia }
}
interface TareaDto {
  id; titulo; descripcion: string | null; prioridad: 'baja' | 'media' | 'alta' | 'urgente';
  estado: 'pendiente' | 'completada' | 'cancelada'; fechaLimite: string | null /* @db.Date */;
  asignadoId; creadaPorId; pomodoros: number; completadaEn: string | null;
  asignado: { id; nombreCompleto; email }; creadaPor: { id; nombreCompleto; email };
  area: { id; nombre; color } | null;
}
```

### 6.2 Escritura simple

| Método y ruta | Permiso | Cuerpo | Respuesta |
|---|---|---|---|
| `POST /eventos` | sesión (grupos según `GET /agenda/grupos`; otro → 403) | `crearEventoSchema` | evento + `participantes` + `sinCuenta: string[]` + `ausentes[]` |
| `POST /eventos/:id/respuesta` | invitado (404 `No estas invitado a este evento`; 400 si está cancelado) | `{ respuesta: 'acepta' \| 'rechaza' }` | `{ eventoId; usuarioId; respuesta }` |
| `POST /eventos/:id/cancelar` | creador o `eventos.ajenos` (403 `Este evento no es tuyo`) | `{ soloFecha?: 'YYYY-MM-DD' }` (una ocurrencia de una serie) | el evento; avisa `evento_cancelado` |
| `POST /tareas` | sesión; a otros con `tareas.equipo` (su gente) o `tareas.todas` | `crearTareaSchema` | `TareaDto[]` (una por asignado) |
| `POST /tareas/:id/completar` \| `reabrir` \| `cancelar` | asignado o creador (`cancelar`: el creador) o `tareas.todas` | `{}` | `TareaDto` |

```ts
crearEventoSchema = {
  titulo: string /* 1..200 */, descripcion?: string | null /* <=2000 */, lugar?: string | null /* <=200 */,
  inicia: string, termina: string /* empiezan con YYYY-MM-DDTHH:mm; mandar ISO UTC; termina > inicia */,
  todoElDia?: boolean,
  participantes?: number[] /* ids de usuario, <=200 */,
  grupos?: Array<{ tipo: 'equipo' | 'area' | 'cargo' | 'empresa'; areaId?: number; cargo?: string }> /* <=20 */,
  recordatorios?: number[] /* minutos antes, 0..43200, <=5 */,
  repetir?: { frecuencia: 'diaria' | 'semanal' | 'quincenal' | 'mensual' | 'mensual_dia_semana' | 'anual'; hasta?: 'YYYY-MM-DD' } | null,
}
crearTareaSchema = {
  titulo: string /* 1..200 */, descripcion?: string | null /* <=2000 */,
  prioridad?: 'baja' | 'media' | 'alta' | 'urgente' /* default media */, fechaLimite?: 'YYYY-MM-DD' | '' | null,
  asignadoId?: number, asignadosIds?: number[] /* <=50 */,
}
```

Citas (si `GET /agenda/config` → `citas: true`): `GET /citas/agendas` (agendas activas para reservar: `{ id; titulo; descripcion; duracionMin; dueno }`), `GET /citas/agendas/:id/disponibilidad?desde&hasta` (`Array<{ inicia; termina }>`), `POST /citas/agendas/:id/reservar` `{ inicia: 'YYYY-MM-DDTHH:mm...', notas?: string /* <=500 */ }`.

---

## 7. Anuncios

Archivos: `apps/api/src/anuncios/*`, `apps/web/src/app/features/anuncios/anuncio-card.ts`, `apps/web/src/app/features/inicio/tablon-inicio.ts`.

Alcance: se ven los de toda la empresa, los de las áreas de la persona y los propios (`anuncios.empresa` ve todos). Un anuncio fuera de alcance o archivado → 404.

| Método y ruta | Permiso | Parámetros / cuerpo | Respuesta |
|---|---|---|---|
| `GET /anuncios` | sesión | `filtro?` (`todos\|noLeidos\|fijados\|eventos\|proximos\|mios\|archivados`), `q?` (<=100), `desde?` (offset 0..10000), `limite?` (1..60, default 50), `area?` (0 = toda la empresa) | `AnuncioDto[]` (fijados primero, `id` desc) |
| `GET /anuncios/resumen` | sesión | — | `{ todos; noLeidos; fijados; eventos; mios; archivados: number; porArea: Array<{ id; nombre; color; total }> }` |
| `GET /anuncios/:id` | sesión | — | `AnuncioDto` + `quienReacciono: Array<{ emoji; nombres: string[] }>` |
| `GET /anuncios/fotos/:fotoId[?tam=vista]` | sesión (cookie) | `tam=vista`: miniatura JPEG ~1080 px si existe | **binario** con su `Content-Type`; `Cache-Control: private, max-age=31536000, immutable` |
| `POST /anuncios/vistos` | sesión | `{ ids: number[] /* 1..100 */ }` | `{ ok: true }` (ignora ajenos y repetidos) |
| `POST /anuncios/:id/reaccion` | sesión | `{ emoji: string /* 1..8 */ }` de la lista fija `EMOJIS` (8 emojis, en `anuncios.service.ts`); el mismo la quita, otro la cambia | `{ reacciones: Array<{ emoji; total }>; miReaccion: string \| null; meGusta: number; yoMeGusta: boolean }` |
| `POST /anuncios/:id/megusta` | sesión | `{}` | igual que reacción con el pulgar (compatibilidad) |
| `GET /anuncios/:id/comentarios` | sesión | — | `ComentarioDto[]` (hasta 200, `id` asc) |
| `POST /anuncios/:id/comentarios` | sesión | `{ cuerpo: string /* 1..1000 */ }` | `ComentarioDto`; avisa al autor (`anuncio_comentario`) |
| `DELETE /anuncios/:id/comentarios/:comentarioId` | quien lo escribió, el autor del anuncio o `anuncios.empresa` | — | `{ ok: true }` |
| `POST /anuncios/:id/agenda` | sesión | `{}` | crea un evento en mi agenda desde un anuncio con `eventoFecha` (400 si no tiene) |
| `DELETE /anuncios/:id` | quien lo publicó o `anuncios.empresa` (si no, 403) | — | `{ ok: true }`; lo borra para todos con fotos, reacciones, comentarios, votos y lecturas, y los avisos `anuncio_nuevo`/`_comentario`/`_recordatorio` que lo nombran; las agendas que sumaron su evento se cancelan (`evento_cancelado`). Auditoría `anuncio.borrar`. Archivar (`PATCH` con `archivado`) solo lo esconde |

```ts
interface AnuncioDto {
  id; titulo; cuerpo: string; fijado: boolean; archivado: boolean; creado: string; actualizado: string;
  eventoFecha: string | null; eventoLugar: string | null;
  autor: { id; nombreCompleto: string | null; email: string; fotoUrl: string | null };
  area: { id; nombre; color } | null;           // null = toda la empresa
  fotos: number[];                              // ids para GET /anuncios/fotos/:fotoId (hasta 4)
  encuadres: Array<{ x: number; y: number; zoom: number }>;   // alineado con fotos
  vistosTotal: number; meGusta: number; comentarios: number;
  primerComentario: ComentarioDto | null;
  yoMeGusta: boolean; reacciones: Array<{ emoji: string; total: number }>; miReaccion: string | null;
  loVi: boolean; mio: boolean; enMiAgenda: boolean;
  lectura: { vieron: number; audiencia: number } | null;   // solo si lo gestiono
}
interface ComentarioDto { id; cuerpo; creado; anuncioId; usuarioId; usuario: { id; nombreCompleto; email; fotoUrl: string | null } }
```

Publicar y editar (`POST /anuncios`, `PATCH /anuncios/:id`, fotos en base64) quedan en la web.
Eliminar está en las dos (2026-10-28): en la app, «Más opciones» de una publicación propia (`mio`).

---

## 8. Notificaciones (campana)

Archivos: `apps/api/src/permisos/permisos.controller.ts` y `permisos.service.ts` (sección "Notificaciones in-app"), `apps/web/src/app/core/shell/shell.ts`.

| Método y ruta | Permiso | Respuesta |
|---|---|---|
| `GET /notificaciones` | sesión | las **últimas 20** filas del outbox `inapp` ya `enviado` del usuario, `enviadoEn` desc (los recordatorios no aparecen antes de su hora) |
| `GET /notificaciones/resumen` | sesión | `{ bandeja: number /* permisos por aprobar */; noLeidas: number }` |
| `POST /notificaciones/leidas` | sesión | `{ ok: true }`; marca **todas** como leídas |
| `GET /notificaciones/avisos` | sesión | `{ solicitudes: boolean; anuncios: boolean; cumpleanos: boolean }` — los interruptores de Configuración → Notificaciones de la app (ADR-092); lo que falta en la cuenta vale `true` |
| `PUT /notificaciones/avisos` | sesión | cuerpo: cualquiera de las tres claves en `true`/`false`; responde los tres valores. Solo recorta lo que sale **por push**: `solicitudes` apaga `permiso_pendiente`, `permiso_pendiente_rrhh`, `permiso_visto_bueno`, `permiso_sin_visto_bueno`, `permiso_en_curso`, `permiso_aviso`, `permiso_anulado`, `permiso_hoja_firmada`, `adelanto_pendiente` y `hora_extra_pendiente`; `anuncios` apaga `anuncio_nuevo` y `anuncio_recordatorio`; `cumpleanos` apaga `cumple_equipo` (y ese aviso ni se crea). La campana sigue mostrando todo lo demás |

```ts
interface NotifDto {          // fila de notificacion_outbox
  id: number; plantilla: string; payload: Record<string, unknown> | null;
  leida: string | null;       // null = sin leer
  creado: string; enviadoEn: string | null;   // en un recordatorio, enviadoEn es la hora del aviso; creado, cuándo se programó
  // además: empresaId, canal ('inapp'), usuarioId, destinatario, estado, intentos, ultimoError, programadoPara
}
```

Cómo la usa la web: cada 30 s pide `/notificaciones/resumen`; si `noLeidas > 0` pide la lista y muestra como emergentes las no leídas con `id` mayor al último visto (guardado en `localStorage`). Al abrir el panel, llama a `POST /notificaciones/leidas`.

### Push al celular (ADR-077)

Cada fila `inapp` que pasa a `enviado` sale también por Firebase Cloud Messaging a los celulares de esa persona que tienen `push_token` (un planificador de la API cada 10 s; `push_enviado` marca las que ya salieron). El mensaje lleva `notification: { title, body }` (los textos de `apps/api/src/push/textos-aviso.ts`, iguales a los de `avisoDe` en la app) y `data: { plantilla, avisoId, ruta? }`; la app abre `ruta` al tocarlo. Con la app abierta, la app lo muestra como notificación local en el canal `avisos` y refresca la campanita. La app registra el token al entrar y la API lo borra al cerrar sesión:

| Método y ruta | Permiso | Respuesta |
|---|---|---|
| `PUT /celulares/mio/push` `{ token /* 20..4096 */ }` | sesión de la app (400 desde la web) | `{ ok: true }` |
| `DELETE /celulares/mio/push` | sesión de la app | `{ ok: true }` |

Sin `FIREBASE_CREDENCIALES` en el `.env` de la API no se manda nada (y nada falla).

### Plantillas

Payload según quien la emite en la API; título y destino según `AVISOS` de `shell.ts` (rutas de la **web**: la app las mapea a sus pantallas).

**Cuándo (ADR-114):** los avisos de un permiso que alguien pide (`permiso_pendiente`, `permiso_visto_bueno`, `permiso_sin_visto_bueno`, `permiso_en_curso`, `permiso_pendiente_rrhh`) y `permiso_aviso` llevan además `desde`, `hasta` (`YYYY-MM-DD`) y, según lo que dure: `dias` (hábiles; con `medioDia: true` y `mitad: 'manana' | 'tarde'` si es medio día) o `horaDesde`, `horaHasta` (`HH:MM`) y `minutos` (los del horario que cubre). El texto dice, por ejemplo, "Ana Pérez pide Permiso: 3 días hábiles, del martes 17/11 al jueves 19/11." o "…: el viernes 13/11 de 08:30 a 10:30, 2 horas." (si el horario no cubre todo el rango, "1 h 50 min de su horario") Lo arman igual `cuandoPermiso` en `textos-aviso.ts` (push), `avisos.ts` (web) y `notificaciones_sheet.dart` (app). El motivo no va: el aviso se lee con el celular bloqueado. Los avisos de antes no traen `dias`: muestran solo las fechas.

| Plantilla | Título web | Payload | Ruta web | Para |
|---|---|---|---|---|
| `tarea_asignada` | Nueva tarea | `tareaId, titulo, de` | `/agenda?tarea={tareaId}` | todos |
| `permiso_pendiente` | Permiso por aprobar | `permisoId, tipo, de` + cuándo (ADR-114) | `/permisos` (bandeja) | jefe |
| `permiso_visto_bueno` | Visto bueno pendiente | `permisoId, tipo, de` + cuándo (ADR-114) | `/permisos?pestana=bandeja` | quien coordina la sede (ADR-097) |
| `permiso_sin_visto_bueno` | Solicitud sin visto bueno | `permisoId, tipo, de, via` + cuándo | `/permisos` | quien está arriba del cargo del visto bueno, cuando en la sede no hay quien lo dé |
| `permiso_pendiente_rrhh` | Permiso por confirmar | `permisoId, tipo, de` + cuándo (ADR-114) | `/permisos/{permisoId}` | RRHH (confirma en la web) |
| `permiso_hoja_firmada` | Hoja firmada recibida | `permisoId, tipo, de` | `/permisos/{permisoId}` | RRHH (registra en la web, ADR-100) |
| `permiso_avanza` | Tu permiso avanza | `permisoId, tipo` | `/permisos` | solicitante |
| `permiso_aprobado` | Permiso aprobado | `permisoId, tipo` | `/permisos` | solicitante |
| `permiso_confirmado` | Firma tu hoja | `permisoId, tipo` | `/permisos/{permisoId}` | solicitante: imprime la hoja, la hace firmar y la envía (ADR-100) |
| `permiso_rechazado` | Permiso rechazado | `permisoId, tipo` | `/permisos` | solicitante |
| `permiso_hoja_de_nuevo` | Firma la hoja de nuevo | `permisoId, tipo` | `/permisos/{permisoId}` | solicitante: RRHH corrigió el tipo, las fechas o lo que dura de lo confirmado; la hoja enviada se descartó |
| `permiso_aviso` | Permiso aprobado | `permisoId, tipo, de` + cuándo | `/inicio` | el área del cargo ("Avisar también a") y la lista fija (ADR-099) |
| `permiso_no_registrado` | Permiso no registrado | `permisoId, tipo, de` | `/inicio` | el jefe que lo aprobó, cuando RRHH no lo registra |
| `permiso_anulado` | Permiso anulado | `permisoId, tipo, de, desde, hasta, por: 'cancelado' \| 'rrhh'` | `/inicio` | ya valía y dejó de valer: quien dio el visto bueno y quienes recibieron `permiso_aviso`; si lo canceló el solicitante, también RRHH y el jefe que lo aprobó (2026-11-02) |
| `adelanto_pendiente` | Adelanto por aprobar | `adelantoId, de` | `/permisos/adelantos/{adelantoId}` | `adelantos.aprobar` |
| `adelanto_aprobado` | Adelanto aprobado | `adelantoId` | `/permisos/adelantos/{adelantoId}` | solicitante |
| `adelanto_rechazado` | Adelanto rechazado | `adelantoId` | `/permisos/adelantos/{adelantoId}` | solicitante |
| `hora_extra_pendiente` | Horas extra por aprobar | `horaExtraId, de, fecha, horas` | `/permisos` (bandeja) | `permisos.gestionar` (la app no aprueba: lo dice) |
| `hora_extra_aprobada` | Horas extra aprobadas | `horaExtraId, fecha, horas` (las aprobadas) | `/permisos` | solicitante |
| `hora_extra_rechazada` | Horas extra rechazadas | `horaExtraId, fecha, horas, motivo` | `/permisos` | solicitante |
| `horas_fuera_horario` | Tus marcas fuera del horario | `mes, mesTexto, horas, cuentan: [{fecha, horas}], noCuentan: [fecha]` | `/permisos` | la persona, a fin de mes (ADR-107): lo que decidió RR.HH. de sus marcas del celular fuera del horario |
| `cita_reservada` | Cita reservada | `eventoId, titulo, de, inicia` | `/agenda?evento={eventoId}` | dueño de la agenda de citas |
| `evento_invitacion` | Invitacion a evento | `eventoId, titulo, de` | `/agenda?evento={eventoId}` | invitados |
| `evento_actualizado` | Evento actualizado | `eventoId, titulo[, de]` | `/agenda?evento={eventoId}` | invitados |
| `evento_cancelado` | Evento cancelado | `eventoId, titulo[, de]` | `/agenda` | invitados |
| `evento_recordatorio` | Recordatorio | `eventoId, titulo, inicia, todoElDia, minutos` | `/agenda?evento={eventoId}` | participantes que no rechazaron |
| `anuncio_nuevo` | Nuevo anuncio | `anuncioId, titulo, de` | `/anuncios?id={anuncioId}` | audiencia |
| `cumple_equipo` | Cumpleaños hoy | `fecha, cantidad, nombres[], empleadoIds[]` | `/agenda` | a las 09:00 de la empresa, quien tiene cerca a quien cumple (su área, su equipo si es jefe, toda la empresa con `agenda.todos`); nunca el propio cumpleañero (ADR-092) |
| `anuncio_comentario` | Comentario nuevo | `anuncioId, titulo, de` | `/anuncios?id={anuncioId}` | autor |
| `anuncio_recordatorio` | Anuncio sin leer | `anuncioId, titulo, de` | `/anuncios?id={anuncioId}` | quienes no lo vieron |
| `erp_control` | Control del ERP | `diferencias, areas` | `/configuracion?tab=integraciones` | admin (no va en la app) |
| `cobros_sin_mandar` | Descuentos por mandar | `mes, mesTexto, cantidad, total, nombres...` | `/descuentos?mes={mes}` | `descuentos.gestionar` (no va) |
| `cobro_fuera` | Una boleta salió sin descontar | `mes, mesTexto, de, monto, prestamo, boleta, documento` | `/descuentos?mes={mes}` | `descuentos.gestionar` (no va) |

Detalle de texto: `tipo` se muestra cambiando `_` por espacio; `evento_recordatorio` arma "empieza en N minutos / horas / es mañana" con `minutos`. Plantilla desconocida → "Notificacion" y `/permisos`. Las `permiso_*` traen `permisoId` aunque la web no lo use: la app puede abrir el detalle directo.

---

## 9. Mi perfil

Archivos: `apps/api/src/fichas/*`, `apps/api/src/kardex/finiquito.controller.ts`, `apps/api/src/kardex/kardex.controller.ts` (requisitos), `apps/web/src/app/features/perfil/*`.

| Método y ruta | Permiso | Cuerpo | Respuesta |
|---|---|---|---|
| `GET /mi-ficha` | sesión | — | `{ vinculado: false }` o `{ vinculado: true } & RespuestaFicha` |
| `PUT /mi-ficha` | sesión (lo propio) | `fichaSchema` | la fila de la ficha + `areaAsignada` (null para el trabajador) |
| `PUT /mi-ficha/foto` | sesión (lo propio) | `{ mime, base64 }` | `{ fotoUrl: string }` |
| `DELETE /mi-ficha/foto` | sesión | — | `{ fotoUrl: null }` |
| `GET /empleados/:id/foto` | sesión (cualquiera de la empresa) | — | binario; 404 `Sin foto` |
| `GET /mi-ficha/sueldo` | **solo la persona** (y el admin con `sueldos.ver` por `/empleados/:id/sueldo`) | — | `Sueldo` |
| `GET /mi-ficha/credencial/token` | sesión (lo propio) | — | `{ token: string; expiraEn: 30; vence: string /* ISO */ }` — el QR del reverso de la credencial (ADR-091): `GX1.<empresa>.<empleado>.<venceMs>.<firma>`, 45 caracteres, vale 30 s. 403 `La credencial esta suspendida` si el empleado está de baja; 400 si la cuenta no tiene empleado |
| `POST /accesos/validar` | sesión (cualquiera de la empresa; portería) | `{ token: string }` | `{ valido: boolean; motivo: string \| null; empleado: { id; nombre; codigo; fotoUrl; area } \| null }` — `empleado` viene aunque el código haya vencido o la credencial esté suspendida (para comparar la cara con la foto); `null` si la firma no coincide o es de otra empresa |
| `GET /mi-ficha/finiquito` | la persona, si el admin prendió "mostrar a la persona" | — | `{ visible: false; motivo }` o `Finiquito` |
| `GET /empleados/{miEmpleadoId}/requisitos` | la persona, `fichas.gestionar` o `kardex.ver` | — | `{ requisitos: Array<{ requisito; estado: 'Recibido' \| 'Pendiente' \| 'No aplica' }>; recibidos; pendientes; noAplica; total; origen: 'erp' \| 'app'; editable }` |
| `POST /auth/cambiar-password` | sesión | ver sección 1 | `{ ok: true }`; además limpia `debeCambiarClave` (ADR-093) |

```ts
interface RespuestaFicha {
  id: number /* empleadoId */; pin; nombre; activo: boolean;
  observaciones: null;          // notas internas de RRHH: al trabajador siempre null
  sucursal: { codigo; nombre }; area: { nombre; color } | null;
  usuario: { id } | null;
  ficha: FichaDto | null;       // null si nunca se cargó
  puedeEditar: boolean;
  jefeDirecto: { nombres: string; via: string } | null;
  aprueba: { nombres: string; via: string } | null;   // quién aprueba sus permisos
  erp: { empleado: string; nombre: string | null; camposBloqueados: string[]; datosTraidos: string | null; camposSoloErp: string[] } | null;
}
interface FichaDto {
  nombres; apellidoPaterno; apellidoMaterno; ci; fechaNacimiento; estadoCivil; emailPersonal; emailCorporativo;
  telefono; direccion; direccionMaps; cargo; fechaIngreso; tipoContrato: string | null;
  genero: 'femenino' | 'masculino' | 'otro' | null;
  salarioBasico: string | null;   // Decimal como texto; solo la persona y el admin; null con ERP conectado
  banco; numeroCuenta; titularCuenta: string | null;
  fotoUrl: string | null;         // "/api/v1/empleados/{id}/foto?v=<ms>": ruta relativa al servidor, con prefijo
  contactos: Array<{ orden; nombre; parentesco; telefono; telefonoAlt; direccion; observacion }>;
}
```

**Guardar (`PUT /mi-ficha`).** Esquema (todo opcional; textos `trim`, máx. 200 salvo `direccion` 400 y `direccionMaps` 600; fechas `YYYY-MM-DD` o `''`):

```ts
fichaSchema = { nombres, apellidoPaterno, apellidoMaterno, ci, fechaNacimiento, estadoCivil, emailPersonal, emailCorporativo,
  telefono, direccion, direccionMaps, cargo, fechaIngreso, tipoContrato, genero, salarioBasico, banco, numeroCuenta, titularCuenta,
  contactos?: Array<{ orden?: 1..9; nombre: string /* 1..120 */; parentesco?; telefono?; telefonoAlt?; direccion?; observacion? }> /* <=5 */ }
```

Del trabajador **solo se aplican**: `nombres`, `apellidoPaterno`, `apellidoMaterno`, `ci`, `fechaNacimiento`, `estadoCivil`, `genero`, `emailPersonal`, `telefono`, `direccion`, `direccionMaps`, `banco`, `numeroCuenta`, `titularCuenta` y `contactos`. El resto se descarta **sin error**. Con el ERP conectado también se descartan `erp.camposBloqueados` y `erp.camposSoloErp` (ci, género, estado civil, email personal, dirección, mapa, tipo de contrato, salario, banco, cuenta, titular): la app debe mostrarlos de solo lectura. Si viene `contactos`, **reemplaza la lista entera** (se borran y se crean). Teléfono y contactos se encolan para el ERP. Sin empleado vinculado: 403 `No puedes editar esta ficha`.

**Foto.** `{ mime: 'image/jpeg' | 'image/png' | 'image/webp', base64: string /* sin el prefijo "data:...;base64,"; máx. 3.000.000 caracteres */ }`. Decodificada, hasta **2 MB** (400 `La foto puede pesar hasta 2 MB`; 400 `La foto tiene que ser JPG, PNG o WebP`). La web la recorta al centro en cuadrado de 512 px y la manda como JPEG. La respuesta trae la nueva `fotoUrl` (con `?v=` nuevo, cacheable).

**Sueldo (`GET /mi-ficha/sueldo`).** Se lee del ERP en el momento y no se guarda. La web lo muestra solo si `ficha.erp` no es null.

```ts
type Sueldo =
  | { disponible: false; motivo: string }   // 'Sin integracion con el ERP o sin vinculo' | 'El empleado ya no esta en el ERP'
  | { disponible: true; empleado: string;
      planilla: { salarioBasico; bonoAntiguedad; totalGanado: number;
                  aportes: Array<{ clave; nombre; de: 'trabajador' | 'empleador'; porcentaje; aplica: boolean; monto: number }>;
                  descuentosTrabajador; aportesEmpleador; liquidoReferencial: number };
      historial: { ok: true; boletas: Array<{ boleta; desde; hasta; pagada: string; totalGanado; descuentos; liquido: number }> }
               | { ok: false; motivo: string } };
```

403 `El sueldo lo ven la persona y el admin` si se pide el de otro. Cuando el admin mira el de otro queda en auditoría.

**Finiquito (`GET /mi-ficha/finiquito`).** `{ visible: false; motivo: 'Todavia no esta disponible' | 'Tu cuenta no esta vinculada a un empleado' }` o `{ visible: true; fecha; fechaIngreso; antiguedad: { anios; meses; dias; texto }; sueldo; origen: 'erp' | 'app'; base: 'boletas' | 'actual'; conceptos: Array<{ clave; nombre; detalle; monto }>; total; tope; deuda; disponible; avisosTexto: string[] }`.

---

## 10. Marcar fuera de la oficina (ADR-066)

Archivos: `apps/api/src/movil/*`, `libs/domain/src/marcas/movil.ts`, `docs/29_MARCAR_FUERA_DE_LA_OFICINA.md`.

### 10.1 El celular

| Método y ruta | Permiso | Respuesta |
|---|---|---|
| `GET /celulares/mio` | sesión | `{ celular: CelularDto \| null; puedeMarcar: boolean; marcaFuera: boolean; mensaje: string; otroActivo: { nombre; ultimoUso } \| null }` |
| `POST /celulares/mio/pedir` `{ motivo /* 3..500 */ }` | sesión de la app | `CelularDto` en `pendiente`; avisa a RRHH (`celular_pedido`). 400 si ya está activo o ya lo pidió. |
| `PUT /celulares/mio/push` `{ token }` / `DELETE /celulares/mio/push` | sesión de la app | el token de Firebase de este celular (sección 8, Push) |
| `GET /celulares[?estado=]` | `marcas.fuera.revisar` | `CelularDto[]` + `usuario: { id; nombre; empleadoId }`, los pendientes primero |
| `GET /celulares/personas` | `marcas.fuera.revisar` | `{ personas: Array<{ usuarioId; empleadoId; nombre; cargo; area; sucursal; habilitado; propio; celulares: CelularDto[]; ultimaMarca }>; otros: Array<{ empleadoId; nombre; cargo }> }`: quien tiene el permiso o algún celular, los que piden cambio primero; `otros`, el resto de la gente con usuario |
| `POST /celulares/personas/:empleadoId/habilitar` `{ habilitado: boolean }` | `marcas.fuera.revisar` | `{ habilitado }`: da o quita el permiso `marcas.fuera` a esa persona (una excepción por usuario de ADR-029; aplica sin volver a entrar). 400 si no tiene usuario; 403 sobre uno mismo |
| `POST /celulares/:id/aprobar` `{}` | `marcas.fuera.revisar` | este queda `activo` y el que estaba activo, `revocado`; avisa a la persona (`celular_resuelto`) |
| `POST /celulares/:id/rechazar` `{ motivo? }` | `marcas.fuera.revisar` | un pedido queda `rechazado`; el activo, `revocado` |

```ts
interface CelularDto { id; estado: 'activo' | 'inactivo' | 'pendiente' | 'rechazado' | 'revocado'; nombre; plataforma; versionApp; motivo; creado; ultimoUso; resueltoPor; resueltoEn }
```

### 10.2 Marcar

**`POST /marcas-fuera`** · permiso `marcas.fuera` · sesión de la app con el celular `activo` (desde la web → 403 `Fuera de la oficina se marca desde la app del celular`).

```ts
{ latitud: number /* -90..90 */, longitud: number /* -180..180 */, precisionM: number /* 0..100000 */,
  ubicacionEn: string /* ISO con zona: cuándo tomó el celular la ubicación */,
  simulada?: boolean /* Position.isMocked de Android */,
  comentario?: string /* 3..300: dónde está o qué está haciendo (ADR-105). La app 2.10 lo exige; las anteriores no lo mandan */,
  foto: { mime: 'image/jpeg' | 'image/png' | 'image/webp', base64: string /* la app la achica: hasta ~700 KB */ } }
// 201
{ id; fecha: 'YYYY-MM-DD'; hora: 'HH:MM' /* del servidor, en la zona de su sucursal */; marcasDelDia: number;
  alertas: Array<{ codigo: 'precision_baja' | 'ubicacion_simulada' | 'ubicacion_vieja' | 'salto_imposible' | 'celular_compartido'; texto }> }
```

Errores: 403 por el estado del celular (el `message` dice qué hacer), 400
`Ya marcaste hace un momento` (menos de 60 s), `Falta la foto`, `La foto no es
una imagen`, `La foto es muy grande`, `Tu usuario no tiene ficha de empleado`,
`Escribe dónde estás o qué estás haciendo (mín. 3 caracteres)`.

**`GET /marcas-fuera/mias?mes=YYYY-MM`** → `MarcaFueraDto[]` (las mías, la más nueva primero).

### 10.3 Revisar (jefe y RRHH)

| Método y ruta | Quién | Respuesta |
|---|---|---|
| `GET /marcas-fuera?estado=por_revisar\|aceptada\|rechazada\|todas&desde&hasta` | la cadena de mando de cada persona, o `marcas.fuera.revisar` (todos) | `MarcaFueraDto[]` + `empleado: { id; nombre; cargo; area; sucursal; fotoPerfil }` + `celular`; hasta 300 |
| `GET /marcas-fuera/resumen` | sesión | `{ porRevisar: number; celulares: number /* cambios de celular pedidos; 0 sin marcas.fuera.revisar */ }` |
| `GET /marcas-fuera/persona/:empleadoId?desde&hasta` | la persona o quien la revisa (otro → 404) | para su ficha: `{ empleado; hoy; desde; hasta /* por defecto, el mes en curso */; propia; puedeRevisar; gestiona /* RRHH */; tieneUsuario; habilitado; celulares: CelularDto[]; hoyMarcas: Array<{ hora; origen; lugar; motivo; movil: MarcaFueraDto \| null }> /* todas las de hoy, más las del celular rechazadas */; marcas: MarcaFueraDto[] /* las del celular del periodo */ }`; cada `MarcaFueraDto` trae `puedeRevisar` |
| `GET /marcas-fuera/:id` | la persona o quien la revisa (otro → 404) | `MarcaFueraDto` + `empleado`, `celular`, `simulada`, `puedeRevisar` (la ventana de la web) |
| `GET /marcas-fuera/:id/foto` | la persona o quien la revisa (otro → 404) | binario; 404 si se borró a los 90 días |
| `POST /marcas-fuera/:id/aceptar` `{}` | quien la revisa (las propias no: 403) | `{ id; estado: 'aceptada' }` |
| `POST /marcas-fuera/:id/rechazar` `{ motivo /* 3..500 */ }` | quien la revisa | borra la marca de la asistencia, avisa a la persona (`marca_fuera_rechazada`) |

```ts
interface MarcaFueraDto { id; fecha; hora; latitud; longitud; precisionM; mapa: string /* Google Maps */;
  alertas: Array<{ codigo; texto }>; comentario: string | null; estado: 'por_revisar' | 'aceptada' | 'rechazada';
  foto: string | null /* "/marcas-fuera/:id/foto" */; fotoBorrada: boolean; revisadoPor; revisadoEn; motivoRechazo }
```

**En los reportes:** cada día de `GET /reportes` y `GET /mi-asistencia` trae
`delCelular: Array<{ hora /* HH:MM:SS, como marca y huerfanas */; id; estado }>`:
las marcas de ese día hechas desde el celular (la web las pinta).

**En otras respuestas:** `GET /marcaciones/recientes`, `GET /marcaciones/dia` y
`GET /mi-asistencia/dia` traen, en cada marca con origen `movil`, su respaldo
(`movil: { id, estado, alertas, precisionM?, foto? }`). `GET /mi-asistencia/dia`
trae además `rechazadas: [{ id, hora, motivo, por }]`: las marcas del celular
que el jefe rechazó ese día (ya no están en `marcas`).

Avisos nuevos de la campana: `marca_fuera_alerta` (`marcaId, de, fecha, hora, alertas`), `marca_fuera_rechazada` (`marcaId, fecha, hora, motivo, por`), `celular_pedido` (`celularId, de, nombre, motivo`), `celular_resuelto` (`celularId, estado, nombre, motivo?`).

## 11. Huecos

Lo que la app necesitaría y hoy no existe en `apps/api`:

1. ~~Solo cookie~~, ~~sesión de 72 h~~, ~~sin dispositivo~~ y ~~no se puede marcar desde el celular~~: resueltos por ADR-066 (secciones 0.2 y 10). Falta una pantalla para listar y cerrar las sesiones de cada persona.
5. **No hay notificaciones push.** No hay endpoint para registrar un token de FCM/APNs ni quien las mande: la web consulta `/notificaciones/resumen` cada 30 s. Sin push, la app solo puede consultar con la app abierta o en segundo plano.
6. **Notificaciones limitadas:** solo las últimas 20, sin paginar, sin filtro de no leídas y sin marcar **una** como leída (`POST /notificaciones/leidas` marca todas). Las rutas de destino son de la web; la app las arma con `plantilla` y `payload`.
7. ~~"Estado de mi equipo" no es del equipo.~~ Resuelto con `/equipo/*` (sección 13, 2026-10-17): el día y la semana de la gente a cargo, filtrados por la cadena de mando; RR.HH. ve a todos.
8. **Las imágenes piden la sesión.** `GET /anuncios/fotos/:id` y `GET /empleados/:id/foto` están detrás de `SessionGuard`: la app las pide con `Authorization: Bearer` (en Flutter, `Image.network(url, headers: ...)`). Las `fotoUrl` vienen como ruta relativa que ya incluye `/api/v1` (`/api/v1/empleados/12/foto?v=...`): se les antepone el origen del servidor, no la base de la API. Lo mismo para los PDF de `/documentos/:id/archivo`.
9. **Errores sin código.** Solo `statusCode` y un `message` en texto (a veces sin tildes). La app no puede distinguir, por ejemplo, "sin saldo" de "anticipación" salvo leyendo el texto. Para validar antes de enviar están `GET /vacaciones/previa` (`bloqueos`) y `GET /adelantos/mio` (`limite`).
10. **Cancelar un permiso aprobado.** La API lo permite (solo frena rechazados y cancelados); la web solo ofrece cancelar en `solicitado` y `aprobado_jefe`. La app debería seguir a la web.
11. **`PUT /mi-ficha` ignora en silencio** los campos que el trabajador no puede tocar o que viven en el ERP, y `contactos` reemplaza la lista entera. La app tiene que mandar la lista completa y deshabilitar lo bloqueado con `erp.camposSoloErp` y `erp.camposBloqueados`.
12. **Sin rangos máximos en `/mi-asistencia` y `/agenda`.** Un rango grande es caro (el motor recalcula cada día). Pedir por mes, como la web.
13. **Horas de eventos sin zona.** `POST /eventos` acepta `YYYY-MM-DDTHH:mm` sin zona y lo interpreta en la zona del **servidor**. La app debe mandar ISO UTC como la web.
14. **Sin versión mínima de app.** No hay endpoint para avisar al celular que se actualice si cambia el contrato de la API.
15. **Los anticipos consultan el ERP en el momento**: `GET /adelantos/:id` refresca el Employee Advance si existe y `GET /adelantos` refresca todos antes de listar. Puede tardar o fallar si el ERP no responde.

## 12. Medición de uso (ADR-072)

La app manda por lotes qué pantalla abrió la persona, qué hizo y qué error
vio. Lo mira solo el admin en Configuración → Uso.

```
POST /uso          Bearer de la app (o cookie de la web)
{
  "versionApp": "2.5.0",                       // solo la app
  "eventos": [                                 // hasta 200 por lote
    { "tipo": "pantalla", "nombre": "/inicio", "en": "2026-10-17T13:02:11Z" },
    { "tipo": "accion",   "nombre": "marcar", "detalle": "Entrada", "en": "..." },
    { "tipo": "error",    "nombre": "GET /agenda", "detalle": "HTTP 503", "en": "..." }
  ]
}
-> { "recibidos": 3 }
```

- `tipo`: `pantalla` (la ruta de go_router sin ids: `/permisos/:id`),
  `accion` (`marcar`, `solicitud.enviar`, `solicitud.aprobar`,
  `solicitud.rechazar`, `anuncio.reaccion`, `anuncio.comentar`,
  `historia.ver`, `tarea.completar`, `perfil.qr`) o `error` (un pedido que
  falló por el servidor o la red; los 4xx no se mandan).
- `en` es cuando pasó en el celular (ISO). Si falta o es rara (más de 5 min
  en el futuro o 30 días en el pasado), vale la hora en que llegó.
- La app acumula en memoria, manda cada minuto, al llegar a 50 eventos y al
  irse a segundo plano (antes guarda la cola en `shared_preferences`). Si el
  envío falla, se reintenta en el siguiente; la cola no pasa de 500.
- `GET /uso/resumen?dias=7|30|90` y `GET /uso/personas?dias=` son del admin
  (`uso.ver`): los usa la web.

## 13. Equipo / Mi equipo (brief 7.13, ADR-073)

La asistencia de la gente a cargo. Pasa quien tiene `reportes.ver` (RR.HH.:
toda la empresa) o `agenda.equipo` / `permisos.aprobar` (jefe: solo su
equipo según el organigrama, igual que la Agenda). Todo sale del motor de
reportes: los mismos números que la web.

```
GET /equipo/hoy?dia=YYYY-MM-DD
-> { dia, alcance: 'empresa'|'equipo', total, enOficina, aTiempo, tarde, sinMarcar, ausentes }
   (la tarjeta de equipo del Inicio; `total` = con turno ese día)

GET /equipo/asistencia?fecha=YYYY-MM-DD
-> { fecha, hoy, ahora: 'HH:MM', alcance, etiqueta: 'Toda la empresa · 18 personas',
     resumen: { conTurno, marcaron, tarde, sinMarcar, ausentes, minutosTrabajados },
     areas: [{ nombre, personas: [{
        empleadoId, nombre, cargo, area, fotoUrl,
        turno: [['08:40','13:00'],['14:00','18:30']],
        marcas: { entrada, salidaAlmuerzo, regreso, salida },   // HH:MM o null
        estado: aTiempo|tarde|salio|sinMarcar|permiso|vacacion|programado|libre,
        minutosRetraso, minutosTrabajados, motivo }] }] }

GET /equipo/semana?desde=YYYY-MM-DD          (cualquier día: se toma su semana de lunes a domingo)
-> { desde, hasta, hoy, dias: [7 fechas], etiqueta,
     areas: [{ nombre, personas: [{ empleadoId, nombre, cargo,
        dias: [{ fecha, llegada, estado, minutosRetraso, entradaEsperada }] }] }] }

POST /equipo/:empleadoId/recordatorio        -> { ok: true }
   Deja el aviso `recordar_marcar` ({ de }) en la campana de esa persona (sin push).
```

- `estado`: `programado` es un día futuro, o hoy antes de la hora de entrada;
  `sinMarcar` es con turno, sin entrada y ya pasó la hora; `salio` tiene la
  marca de salida; `libre` no tiene turno (o es feriado).
- `minutosTrabajados`: los tramos marcados; el que sigue abierto cuenta hasta
  `ahora` solo si la fecha es hoy.
- La app no descarga el Excel del día (el enlace necesita la sesión); está en
  la web, Reportes.

## 14. Reglas de anticipos y préstamos (ADR-074)

```
GET /solicitudes/elegibilidad            cualquier sesión (también viene en GET /adelantos/mio como `elegibilidad`)
-> { conReglas,                           // si las reglas de RR.HH. están mandando
     anticipo: { permitido, motivo, maxBs, diaDesde, diaHasta },
     prestamo: { permitido, motivo, maxBs, cuotasMaximas, cuotaMaxBs } }

GET /config/finanzas                      permiso finanzas.reglas
PUT /config/finanzas                      { activas, anticipo{...}, prestamo{...}, mensajeBloqueo, bloqueados:[{empleadoId, motivo}] }
```

La app muestra el tipo "Bloqueado" con `motivo` cuando `conReglas` y no está
permitido, y en el recuadro de la regla "Máximo Bs X. Puedes pedirlo del D1
al D2 de cada mes" / "Máximo Bs X y hasta N cuotas, con cuotas de hasta Bs Y
al mes". `POST /adelantos` responde 400 con el mismo motivo si el pedido no
entra.

## 15. Anuncios: encuesta, lectura obligatoria y guardados (ADR-075)

Campos nuevos en cada anuncio de `GET /anuncios`:

```
lecturaObligatoria: boolean
lecturaConfirmada:  { yoLei, leidos, total } | null     // solo si es obligatoria
encuesta:           { opciones: [{ id, texto, votos, porcentaje }], miVoto, total, cierra, cerrada } | null
guardado:           boolean
van:                number                                // cuántos sumaron el evento a su agenda
```

```
POST /anuncios/:id/voto      { opcionId }  -> la encuesta actualizada
POST /anuncios/:id/lectura                 -> { yoLei: true, leidos, total }
POST /anuncios/:id/guardar                 -> { guardado: true|false }  (alterna)
GET  /anuncios?filtro=guardados
POST /anuncios                 acepta ademas lecturaObligatoria y encuesta: { opciones: [2..5], cierra?: ISO }
```

El video sigue siendo el enlace de YouTube dentro del texto: la app lo saca
con la misma expresión que la web (`youtu.be/…`, `watch?v=…`, `/embed/…`),
muestra `https://img.youtube.com/vi/ID/hqdefault.jpg` y abre YouTube.

## 16. Anuncios: qué se puede publicar y el texto con fondo (ADR-078)

`AnuncioDto` suma `fondo: string | null` (un fondo de la marca: `azul`, `mar`, `verde`, `noche`, `morado`, `calido`; o un color `#rrggbb`) y `colorTexto: string | null`. La app pinta el degradado por nombre (`fondosAnuncio` en `texto_fondo.dart`, igual que `FONDOS_ANUNCIO` en `libs/shared`).

`POST /anuncios` y `PATCH /anuncios/:id` aceptan `fondo` y `colorTexto` (al editar, `fondo: null` lo quita). Reglas: con fondo no van fotos (400 `Un texto con fondo no lleva fotos`) ni enlace de YouTube (400 `Un texto con fondo no lleva video`), y el cuerpo va hasta 280 letras (400 `El texto con fondo va hasta 280 letras`); `fondo` tiene que ser uno de la marca o `#rrggbb` y `colorTexto` un `#rrggbb` (400). El título sigue siendo obligatorio para la API: la app y la web lo arman con el principio del mensaje si la persona no lo escribe.

No hay columna `tipo`: el tipo de un anuncio se deduce (fondo → texto con fondo; opciones → encuesta; fecha o lugar → evento; enlace de YouTube → video; fotos → fotos; si no, texto). Migración `20261019170000_anuncio_fondo`.

## 17. Términos y privacidad (ADR-084)

Antes de usar la app, la persona lee y acepta los términos vigentes, una sola
vez (si ya aceptó en la web, la app no los pide). El login y `/auth/me` traen
`terminosPendientes: true|false` en `usuario`; mientras sea `true`, la app
muestra `/terminos` antes de todo.

También traen `debeCambiarClave: true|false` (ADR-093): entró con la clave inicial
que le dio el admin. Mientras sea `true`, la app muestra `/cambiar-clave` (antes que
los términos) y la web abre el diálogo de contraseña sin poder cerrarlo; se limpia con
`POST /auth/cambiar-password`.

```
GET /terminos                Bearer
-> {
  "texto": {
    "version": "2026-10-22",                   // la fecha del texto; cambia cuando cambia el texto
    "titulo": "...", "intro": "...",
    "secciones": [ { "titulo": "1. ...", "parrafos": ["..."], "items": ["..."],
                     "tabla": { "cabecera": ["Dato", "Para qué", "Cuándo se toma"], "filas": [["...", "...", "..."]] } } ],
    "responsable": "GEMMATEX TEXBOL S.R.L.", "contacto": "sistemas@gemmatex.com.bo"
  },
  "aceptacion": { "version": "2026-10-22", "aceptado": "2026-10-22T21:15:00.000Z", "cliente": "movil" } | null,
  "pendiente": true
}

POST /terminos/aceptar       { "version": "2026-10-22" }   // la versión que se mostró
-> { "version", "aceptado", "cliente" }
   403: la versión ya no es la vigente → volver a pedir GET /terminos y mostrar el texto nuevo.
```

- La app dibuja las secciones: párrafos, puntos y la tabla fila por fila
  (en el celular no entra en columnas). "Acepto y continuar" se habilita al
  llegar al final del texto y marcar la casilla.
- Después, Configuración → Acerca de → Términos y privacidad relee el texto
  (`/terminos?leer=1`).
