# Arquitectura V2

> Monorepo TypeScript: Angular + NestJS + Prisma. Dominio puro en el centro,
> IO en los bordes. Todo corre en Docker desde el día 1.

---

## 1. Vista de despliegue

```
                         Internet
                            │
                   ┌────────▼────────┐
                   │  Caddy (HTTPS)  │   dms.gemmatex.store      → receptor
                   │  o Cloudflare   │   asistencia.gemmatex.store → web + api
                   └───┬────────┬────┘
             /iclock/* │        │  /  (Angular)   /api/v1 (NestJS)
                       ▼        ▼
               ┌───────────┐  ┌───────────┐
               │ receptor  │  │    api    │     web = estáticos Angular
               │ (NestJS)  │  │ (NestJS)  │     servidos por Caddy
               │  :8000    │  │  :8080    │
               │ + workers │  └─────┬─────┘
               └─────┬─────┘        │
                     └──────┬───────┘
                            ▼
                     ┌────────────┐
                     │ Postgres 16│   (único estado del sistema)
                     └────────────┘
```

- **receptor** — solo `/iclock/*` + workers programados (monitoreo offline,
  expiración de comandos, despacho de outbox, cleanup). Nunca se reinicia
  por cambios de UI.
- **api** — REST `/api/v1` para el frontend (y futura API pública/móvil).
- **web** — build de Angular servido como estáticos por Caddy (sin SSR: es
  una app interna con login, no necesita SEO).
- `MIRROR_URL` opcional en el receptor (fan-out a dev/staging, doc 08).

## 2. Monorepo (pnpm workspaces)

```
ASISTENCIA_BIOMETRICO-V2/
├── package.json / pnpm-workspace.yaml
├── docker/
│   ├── compose.yml               # perfiles: dev / prod
│   ├── Dockerfile.api            # también corre migrations al arrancar
│   ├── Dockerfile.receptor
│   ├── Dockerfile.web            # build Angular → Caddy
│   └── Caddyfile
├── docs/                         # este plan
├── apps/
│   ├── web/                      # Angular 20 + Tailwind 4
│   │   └── src/app/
│   │       ├── core/             # auth, interceptors, guards por rol, layout shell
│   │       ├── features/
│   │       │   ├── dashboard/    # dashboard por rol
│   │       │   ├── mi-asistencia/# autoservicio del trabajador
│   │       │   ├── empleados/
│   │       │   ├── reportes/     # lista, planilla imprimible, excel
│   │       │   ├── permisos/     # solicitud + bandejas jefe/rrhh
│   │       │   ├── equipos/      # dispositivos, sincronizar, salud
│   │       │   └── configuracion/# modales: turnos, tolerancias, feriados,
│   │       │                     #          áreas, usuarios, empresa
│   │       └── ui/               # wrappers de libs/ui si hace falta
│   ├── api/                      # NestJS (Fastify)
│   │   └── src/modules/
│   │       ├── auth/             # login email+pass, sesiones, guards
│   │       ├── usuarios/  empleados/  areas/  sucursales/
│   │       ├── dispositivos/  marcaciones/  turnos/
│   │       ├── permisos/         # flujo solicitud → jefe → rrhh
│   │       ├── reportes/         # invoca libs/domain + exceljs
│   │       ├── ajustes/  auditoria/  notificaciones/
│   │       └── tenancy/          # interceptor empresaId (ADR-006)
│   └── receptor/                 # NestJS mínimo
│       └── src/
│           ├── iclock/           # controller /iclock/* (texto plano, raw body)
│           ├── ingesta/          # guardar marcas, resolver empleado, autodiscovery
│           ├── comandos/         # cola con ciclo de vida (ADR-008)
│           └── workers/          # cron: offline, outbox, expiración, cleanup
├── libs/
│   ├── domain/                   # motor puro (sin Nest, sin Prisma)
│   │   ├── motor/                # asignación, jornada, infracciones, resumen
│   │   ├── adms/                 # parsers ATTLOG/OPERLOG/devicecmd (puros)
│   │   └── rules/                # tolerancias, feriados, permisos
│   ├── db/                       # schema.prisma + client + seed
│   ├── shared/                   # DTOs + schemas Zod (los usa web Y api)
│   └── ui/                       # tema Gemmatex para PrimeNG (tokens) +
│                                 # wrappers finos (Modal, Toast, Confirm) +
│                                 # componentes de marca (planilla, timeline,
│                                 # calendario asistencia)
└── tools/
    └── fake-device/              # simulador biométrico ADMS (TS)
```

### Qué tipo de proyecto es esto: un monorepo

Un **monorepo** (mono-repositorio) es un solo repositorio que contiene varias
aplicaciones y librerías versionadas juntas. Es el patrón estándar de los
productos SaaS modernos (y de Google/Meta a otra escala). Lo contrario es el
*polyrepo*: un repo por app (como las APIs del VPS actual de la empresa).

Dos conceptos que no hay que mezclar:

| Eje | Qué elegimos | Término |
|-----|--------------|---------|
| Organización del código | Todo en un repo, dividido en `apps/*` y `libs/*` | **Monorepo** (herramienta: **pnpm workspaces**) |
| Ejecución en producción | 3 procesos separados (web estática, api, receptor) | Servicios separados con dominio compartido (no llega a "microservicios" y no lo necesita) |

Cómo funciona el monorepo en la práctica:

- `pnpm-workspace.yaml` declara `apps/*`, `libs/*` y `tools/*` como paquetes
  (*workspace packages*). Un solo `pnpm install`, un solo lockfile.
- Los paquetes se referencian entre sí como dependencias normales:
  `"@asistencia/db": "workspace:*"`. Cuando `libs/shared` cambia, la web y la
  api lo ven al instante — sin publicar paquetes npm ni copiar código.
- El beneficio clave: los tipos del permiso, el motor de cálculo y el cliente
  de DB viven **una sola vez** en `libs/` y todos los consumen. En un
  polyrepo eso sería código duplicado o paquetes publicados (donde los
  proyectos chicos se pudren).
- Se obtiene lo mejor de ambos mundos: operar servicios separados (deployar
  la web sin cortar el receptor) con la comodidad de un solo repo.
- Nx o Turborepo (caché de builds sobre workspaces) quedan como opción si el
  build se vuelve lento; hoy no hacen falta.

Reglas de dependencia (se validan con lint):

1. `libs/domain` no importa nada de Nest, Prisma ni Angular. Funciones puras.
2. `libs/shared` solo tipos y Zod. Es el contrato web↔api: un solo lugar
   donde vive "qué es una SolicitudPermiso".
3. `apps/*` importan de `libs/*`, nunca entre sí.
4. Ningún archivo > 300 líneas (V1 terminó con tres de ~1000).

## 3. Roles y visibilidad

| Capacidad                                     | trabajador |       jefe_area        | rrhh | admin |
| --------------------------------------------- | :--------: | :--------------------: | :--: | :---: |
| Ver **su** asistencia y minutos de retraso    |     Sí     |           Sí           |  Sí  |  Sí   |
| Solicitar permiso                             |     Sí     | Sí (va directo a RRHH) |  Sí  |  Sí   |
| Ver asistencia/retrasos de **su área**        |     —      |           Sí           |  Sí  |  Sí   |
| Aprobar permisos (etapa 1, su área)           |     —      |           Sí           |  —   |  Sí   |
| Ver **toda** la empresa                       |     —      |           —            |  Sí  |  Sí   |
| Aprobar permisos (etapa 2, final)             |     —      |           —            |  Sí  |  Sí   |
| Reportes completos + Excel                    |     —      |        su área         |  Sí  |  Sí   |
| Marcas manuales (con auditoría)               |     —      |           —            | Sí*  |  Sí   |
| Gestionar empleados/áreas                     |     —      |           —            |  Sí  |  Sí   |
| Configuración (turnos, tolerancias, feriados) |     —      |           —            |  —   |  Sí   |
| Usuarios, dispositivos, log, empresa          |     —      |           —            |  —   |  Sí   |

\* `rrhh` requiere `canEditMarks` (flag por usuario, como V1).

- La relación jefe→área vive en `area_jefe` (un jefe puede tener varias
  áreas; un área puede tener suplente).
- El guard de Nest resuelve el **alcance** (propio / área / empresa) y lo
  inyecta en la query — la visibilidad no se decide en el frontend.
- `usuario.empleadoId` (ADR-009) conecta el login con sus marcas para
  "mi asistencia".

## 4. Flujos principales

### 4.1 Ingesta de una marca

```
equipo ──POST /iclock/cdata?SN=X&table=ATTLOG──► receptor/iclock
  → domain/adms.parseAttlog(body)               (puro)
  → ingesta.guardarMarcas(sn, [...])
      1. touch dispositivo (ultimaVez)
      2. INSERT marcacion ON CONFLICT DO NOTHING   (idempotente)
      3. resolver empleado por (sucursal_del_sn, pinRaw)
         · no existe → placeholder + encolar DATA QUERY USERINFO
           (solo si no hay comando pendiente para ese PIN — ADR-008)
      4. recalcular jornada afectada (jornada_calculada)
  → "OK" siempre, <50ms
```

### 4.2 Poll de comandos y ACK

```
equipo ──GET /iclock/getrequest?SN=X──► comandos.entregar(sn)
      SELECT ... WHERE estado='pendiente' FOR UPDATE SKIP LOCKED
      → "C:{id}:{cmd}"  (id de la tabla = CmdId → correlación exacta)

equipo ──POST /iclock/devicecmd (ID=...&Return=0)──► comandos.ack(id, ret)
      → ack_ok / ack_error ; worker expira entregados sin ACK (10 min)
```

### 4.3 Solicitud de permiso (ADR-010)

```
trabajador (web) ── crea solicitud (tipo, rango, motivo) ──► estado: solicitado
   → notificación in-app + badge al jefe de su área
jefe_area ── bandeja "Por aprobar" ── aprueba/rechaza ──► aprobado_jefe | rechazado
   → notificación a RRHH (o al trabajador si rechazo)
rrhh ── bandeja final ── aprueba/rechaza ──► aprobado | rechazado
   → notificación al trabajador y al jefe
motor: los días cubiertos por permiso `aprobado` no cuentan falta
auditoría: cada transición queda registrada (quién, cuándo, comentario)
```

Casos especiales: solicitante jefe de área → salta a RRHH. RRHH/admin pueden
registrar permisos directamente `aprobado` (caso V1: evidencia externa).
Empleado sin cuenta web → RRHH registra por él.

### 4.4 Reporte

```
web /reportes ──► api/reportes ──► repos: marcas + turnos + feriados + permisos
  → libs/domain/motor: jornadas → días calculados → resumen
  → JSON al frontend (planilla Angular con print CSS) | exceljs
```

El motor jamás toca la DB: recibe todo resuelto (ADR-005).

## 5. Observabilidad y operación

| Qué             | Cómo                                                                    |
| --------------- | ----------------------------------------------------------------------- |
| Logs            | pino JSON: `{ts, level, msg, sn, pin, empresaId, reqId}`; pretty en dev |
| Health          | `/healthz` en api y receptor (chequea DB); compose los usa              |
| Equipo offline  | worker: `ultimaVez` > N min → `offline` + notificación (gap real de V1) |
| Reloj desfasado | `recibida − punchTime` → `clockOffsetS` por dispositivo + alerta        |
| Backup          | `pg_dump` nocturno + rotación + restore ensayado (fase 4)               |
| Auditoría       | toda mutación web: quién, qué, antes/después (JSONB)                    |

## 6. Seguridad (checklist de diseño)

- [ ] Login **email corporativo + contraseña**; argon2id; rate-limit por IP y cuenta
- [ ] Sesiones server-side en DB (revocables, expiran); cookie `HttpOnly + Secure + SameSite=Lax`
- [ ] CSRF: XSRF-TOKEN cookie + header automático de Angular HttpClient
- [ ] Guards por rol **y** por alcance (propio/área/empresa) en la API — nunca solo en el front
- [ ] Setup wizard fuerza admin inicial; aviso si queda 1 solo admin (como V1)
- [ ] CLI de emergencia (`reset-password`) vía `docker exec`
- [ ] `/iclock/*` jamás sirve sesiones ni JSON de negocio; allowlist opcional de SN
- [ ] Tests de fuga entre tenants (fase comercial) y entre alcances (desde F2:
      un trabajador no puede pedir datos de otro cambiando el id en la URL)
- [ ] Secrets solo por env (`.env` fuera de git)
