# Schema Postgres V2

> Modelo de datos completo. Multi-tenant desde el día 1 (ADR-006), sucursales
> reales (ADR-002), tiempos en `timestamptz` UTC (ADR-007), usuario ≠ empleado
> (ADR-009) y permisos con flujo de dos etapas (ADR-010).
> Se implementa en `libs/db/schema.prisma` (Prisma Migrate); este SQL es la
> referencia conceptual — nombres en camelCase en Prisma, snake_case en DB.

Convenciones:

- Toda tabla de negocio lleva `empresa_id` + índice. Fase 1: una empresa seed.
- PKs `bigint GENERATED ALWAYS AS IDENTITY` (surrogate), salvo catálogos.
- `citext` para usernames/códigos case-insensitive (`CREATE EXTENSION citext`).
- Nombres en español, como V1, para continuidad mental con el dominio.

---

## 1. Tenancy y organización

```sql
CREATE TABLE empresa(
    id          bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    nombre      text NOT NULL,
    slug        citext UNIQUE NOT NULL,          -- para URLs/white-label
    timezone    text NOT NULL DEFAULT 'America/La_Paz',
    activa      boolean NOT NULL DEFAULT true,
    branding    jsonb NOT NULL DEFAULT '{}',     -- logo, colores (doc 05)
    creada      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sucursal(
    id          bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empresa_id  bigint NOT NULL REFERENCES empresa(id),
    codigo      citext NOT NULL,                 -- 'LLJ', 'OF' (corto, sin guiones)
    nombre      text NOT NULL,
    timezone    text,                            -- NULL = hereda de empresa
    horario_semanal_id bigint REFERENCES horario_semanal(id),  -- default de la sucursal (ADR-013)
    UNIQUE(empresa_id, codigo)
);

CREATE TABLE area(
    id          bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empresa_id  bigint NOT NULL REFERENCES empresa(id),
    nombre      citext NOT NULL,
    color       text,                            -- dot de color en listas (V1)
    UNIQUE(empresa_id, nombre)
);

-- Jefes de área: quién aprueba la etapa 1 de los permisos de esa área.
-- Un jefe puede tener varias áreas; un área puede tener titular + suplente.
CREATE TABLE area_jefe(
    area_id     bigint NOT NULL REFERENCES area(id) ON DELETE CASCADE,
    usuario_id  bigint NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    es_suplente boolean NOT NULL DEFAULT false,
    PRIMARY KEY (area_id, usuario_id)
);
```

## 2. Dispositivos

```sql
CREATE TABLE dispositivo(
    id              bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empresa_id      bigint NOT NULL REFERENCES empresa(id),
    sucursal_id     bigint NOT NULL REFERENCES sucursal(id),
    sn              text UNIQUE NOT NULL,        -- 'SPK7250200016'
    alias           text,                        -- 'Puerta principal'
    autorizado      boolean NOT NULL DEFAULT true,
    primera_vez     timestamptz NOT NULL DEFAULT now(),
    ultima_vez      timestamptz,                 -- último contacto (cualquier request)
    ultimo_getrequest timestamptz,               -- para monitoreo offline
    estado          text NOT NULL DEFAULT 'online'
                    CHECK (estado IN ('online','offline','nunca_visto')),
    info            jsonb NOT NULL DEFAULT '{}', -- firmware, capacidad (de OPTIONS)
    clock_offset_s  integer,                     -- desfase detectado del reloj (§ motor)
    horario_semanal_id bigint REFERENCES horario_semanal(id)
                    -- ADR-013: horario propio del equipo. Los empleados cuyo
                    -- dispositivo habitual es este lo heredan si no tienen
                    -- asignación personal.
);
```

> Un SN desconocido que empuja: se registra con `sucursal_id` de una sucursal
> "sin asignar" de la empresa default y `autorizado=true` (fase 1, fricción
> cero como V1). En `/sincronizar` se le asigna sucursal real. La asignación
> de sucursal es **obligatoria antes** de resolver empleados (evita el
> problema de huérfanos de v1.8).

## 3. Empleados

```sql
CREATE TABLE empleado(
    id           bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empresa_id   bigint NOT NULL REFERENCES empresa(id),
    sucursal_id  bigint NOT NULL REFERENCES sucursal(id),
    pin          text NOT NULL,                  -- PIN tal cual en el equipo ('5')
    nombre       text NOT NULL,
    area_id      bigint REFERENCES area(id),
    dispositivo_habitual_id bigint REFERENCES dispositivo(id),
                 -- ADR-013: se fija solo al descubrirlo (1er equipo donde
                 -- marca); editable. De aquí hereda el horario del equipo.
    activo       boolean NOT NULL DEFAULT true,
    observaciones text,
    creado       timestamptz NOT NULL DEFAULT now(),
    actualizado  timestamptz NOT NULL DEFAULT now(),
    UNIQUE(empresa_id, sucursal_id, pin)         -- ← reemplaza el hack 'LLJ-5'
);
```

Dos personas con PIN `5` en sucursales distintas = dos filas. Nada de
prefijos: la resolución de una marca es
`dispositivo.sn → sucursal_id` + `pin_raw` → `empleado`.

## 4. Marcaciones

```sql
CREATE TABLE marcacion(
    id             bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empresa_id     bigint NOT NULL REFERENCES empresa(id),
    dispositivo_id bigint REFERENCES dispositivo(id),   -- NULL si origen=manual
    empleado_id    bigint REFERENCES empleado(id),      -- resuelta al ingerir
    pin_raw        text NOT NULL,                -- lo que mandó el equipo
    punch_time     timestamptz NOT NULL,         -- UTC (convertida con tz del equipo)
    punch_local    timestamp NOT NULL,           -- hora local de la sucursal (para el motor)
    status         smallint,                     -- 0=in/1=out... (pista, no verdad)
    verify         smallint,                     -- huella/cara/tarjeta
    origen         text NOT NULL DEFAULT 'biometrico'
                   CHECK (origen IN ('biometrico','manual','api')),
    motivo         text,                         -- obligatorio si origen='manual'
    creado_por     bigint REFERENCES usuario(id),-- quién la agregó (manual)
    recibida       timestamptz NOT NULL DEFAULT now(),
    raw            text,                         -- línea cruda (debug)
    UNIQUE(dispositivo_id, pin_raw, punch_time)  -- idempotencia del resync
);

CREATE INDEX ix_marcacion_empleado_dia ON marcacion(empleado_id, punch_local);
CREATE INDEX ix_marcacion_empresa_dia  ON marcacion(empresa_id, punch_local);
```

Notas:

- `punch_local` reemplaza a la columna generada `fecha` de V1 pero con hora
  completa: el motor agrupa por **jornada**, no por fecha (turnos nocturnos),
  así que necesita el timestamp local, no solo el día.
- Las marcas manuales usan `dispositivo_id NULL` + `origen='manual'` +
  `motivo` obligatorio (reemplaza al `sn='MANUAL'` de V1).
- `recibida - punch_time` sirve para detectar reloj desfasado del equipo
  (`clock_offset_s`).
- Volumen: ~18k marcas/año/equipo (medido en V1). A 10 equipos son 180k/año —
  Postgres ni se entera. Particionar por año solo si algún día hay cientos de
  equipos (el schema no lo impide).

## 5. Turnos y horarios (el corazón nuevo — detalle en doc 04)

```sql
CREATE TABLE turno(
    id          bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empresa_id  bigint NOT NULL REFERENCES empresa(id),
    nombre      text NOT NULL,                   -- 'Oficina', 'Nocturno', 'Sábado corto'
    activo      boolean NOT NULL DEFAULT true
);

-- N bloques por turno (V1 tenía 4 slots fijos). Un bloque = intervalo de
-- presencia esperada. El almuerzo es el hueco entre bloques.
CREATE TABLE turno_bloque(
    id          bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    turno_id    bigint NOT NULL REFERENCES turno(id) ON DELETE CASCADE,
    orden       smallint NOT NULL,               -- 1, 2, ...
    hora_inicio time NOT NULL,                   -- '22:00'
    hora_fin    time NOT NULL,                   -- '06:00' (< inicio ⇒ cruza medianoche)
    UNIQUE(turno_id, orden)
);

-- Horario semanal: qué turno corresponde a cada día de semana.
CREATE TABLE horario_semanal(
    id          bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empresa_id  bigint NOT NULL REFERENCES empresa(id),
    nombre      text NOT NULL,                   -- 'Horario general'
    es_default  boolean NOT NULL DEFAULT false   -- el global de la empresa
);

CREATE TABLE horario_semanal_dia(
    horario_id  bigint NOT NULL REFERENCES horario_semanal(id) ON DELETE CASCADE,
    dia_semana  smallint NOT NULL CHECK (dia_semana BETWEEN 0 AND 6),  -- 0=lunes
    turno_id    bigint REFERENCES turno(id),     -- NULL = no laborable
    PRIMARY KEY (horario_id, dia_semana)
);

-- Patrón rotativo: secuencia de turnos que se repite (ej. 6x2, mañana/tarde/noche).
CREATE TABLE patron_rotativo(
    id          bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empresa_id  bigint NOT NULL REFERENCES empresa(id),
    nombre      text NOT NULL,
    largo_dias  smallint NOT NULL                -- longitud del ciclo
);

CREATE TABLE patron_rotativo_dia(
    patron_id   bigint NOT NULL REFERENCES patron_rotativo(id) ON DELETE CASCADE,
    indice      smallint NOT NULL,               -- día 0..largo-1 del ciclo
    turno_id    bigint REFERENCES turno(id),     -- NULL = descanso
    PRIMARY KEY (patron_id, indice)
);

-- Asignación por empleado, con vigencia (historial de cambios de horario).
CREATE TABLE empleado_horario(
    id           bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empleado_id  bigint NOT NULL REFERENCES empleado(id),
    desde        date NOT NULL,
    hasta        date,                           -- NULL = vigente
    horario_id   bigint REFERENCES horario_semanal(id),
    patron_id    bigint REFERENCES patron_rotativo(id),
    patron_ancla date,                           -- fecha donde el ciclo arranca en índice 0
    CHECK (num_nonnulls(horario_id, patron_id) = 1)
);
```

Resolución del turno esperado de un empleado en una fecha (ADR-013):

```
1. empleado_horario vigente en esa fecha
     → si horario_id: horario_semanal_dia[dia_semana]
     → si patron_id:  patron_rotativo_dia[(fecha - patron_ancla) % largo_dias]
2. sin asignación personal → dispositivo_habitual.horario_semanal_id
3. sin horario en el equipo → sucursal.horario_semanal_id
4. sin horario en la sucursal → horario_semanal default de la empresa
```

Así "cada biométrico tiene su propio horario": configurar el horario del
equipo (modal de Dispositivos) cubre a todos los que marcan ahí, y las
asignaciones personales/patrones siguen ganando cuando existen.

## 6. Reglas: tolerancias, feriados, permisos

```sql
CREATE TABLE regla_tolerancia(
    id             bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empresa_id     bigint NOT NULL REFERENCES empresa(id),
    ambito         text NOT NULL CHECK (ambito IN ('empresa','sucursal','empleado')),
    sucursal_id    bigint REFERENCES sucursal(id),
    empleado_id    bigint REFERENCES empleado(id),
    vigente_desde  date,
    vigente_hasta  date,                         -- rangos = 'tolerancias especiales' V1
    entrada_min          smallint NOT NULL DEFAULT 5,
    almuerzo_min         smallint NOT NULL DEFAULT 0,
    ventana_entrada_min  smallint NOT NULL DEFAULT 180,
    ventana_almuerzo_min smallint NOT NULL DEFAULT 90,
    ventana_salida_min   smallint NOT NULL DEFAULT 180
);
-- Resolución: empleado > sucursal > empresa; rango vigente más específico gana.

CREATE TABLE feriado(
    id          bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empresa_id  bigint NOT NULL REFERENCES empresa(id),
    fecha       date NOT NULL,
    nombre      text NOT NULL,
    recargo     numeric(3,1) NOT NULL DEFAULT 2.0,   -- feriado trabajado paga N×
    UNIQUE(empresa_id, fecha)
);

-- Flujo de dos etapas (ADR-010): trabajador → jefe de área → RRHH.
CREATE TABLE permiso(
    id           bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empresa_id   bigint NOT NULL REFERENCES empresa(id),
    empleado_id  bigint NOT NULL REFERENCES empleado(id),
    tipo         text NOT NULL CHECK (tipo IN
                 ('vacacion','licencia_medica','permiso_goce','permiso_sin_goce','otro')),
    fecha_desde  date NOT NULL,
    fecha_hasta  date NOT NULL,
    medio_dia    boolean NOT NULL DEFAULT false,
    motivo       text NOT NULL,
    estado       text NOT NULL DEFAULT 'solicitado'
                 CHECK (estado IN ('solicitado',      -- esperando al jefe de área
                                   'aprobado_jefe',   -- esperando a RRHH
                                   'aprobado',        -- final: descuenta faltas
                                   'rechazado',
                                   'cancelado')),     -- por el solicitante
    etapa_rechazo   text CHECK (etapa_rechazo IN ('jefe','rrhh')),
    rechazo_motivo  text,
    solicitado_por  bigint NOT NULL REFERENCES usuario(id),
    aprobado_jefe_por bigint REFERENCES usuario(id),
    aprobado_jefe_en  timestamptz,
    aprobado_rrhh_por bigint REFERENCES usuario(id),
    aprobado_rrhh_en  timestamptz,
    creado       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_permiso_bandeja ON permiso(empresa_id, estado);
CREATE INDEX ix_permiso_empleado ON permiso(empleado_id, fecha_desde);
```

Reglas del flujo:

- Solo `aprobado` descuenta faltas en el motor.
- Solicitante jefe de área → nace en `aprobado_jefe` (salta su propia etapa).
- RRHH/admin pueden **registrar directo** en `aprobado` (caso V1: evidencia
  externa, o empleado sin cuenta web) — queda igual auditado.
- Solapamiento con otro permiso vigente del mismo empleado → rechazado por
  validación al crear.
- Cada transición: notificación in-app al siguiente actor + fila en
  `auditoria` (quién, cuándo, comentario).

## 7. Cola de comandos ADMS (ciclo completo, ADR-008)

```sql
CREATE TABLE comando_dispositivo(
    id            bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,  -- = CmdId
    dispositivo_id bigint NOT NULL REFERENCES dispositivo(id),
    cmd           text NOT NULL,                 -- 'DATA QUERY ATTLOG ...' (TABs!)
    estado        text NOT NULL DEFAULT 'pendiente'
                  CHECK (estado IN ('pendiente','entregado','ack_ok','ack_error','expirado')),
    creado        timestamptz NOT NULL DEFAULT now(),
    creado_por    bigint REFERENCES usuario(id), -- NULL = sistema (autodiscovery)
    entregado_en  timestamptz,
    ack_en        timestamptz,
    ack_return    text,                          -- Return= del devicecmd
    contexto      jsonb NOT NULL DEFAULT '{}'    -- ej. {"pin":"5","tipo":"userinfo"}
);

CREATE INDEX ix_comando_pendiente ON comando_dispositivo(dispositivo_id)
    WHERE estado = 'pendiente';
```

Worker: `entregado` sin ACK en 10 min → `expirado`. Autodiscovery consulta
`contexto->>'pin'` antes de re-encolar USERINFO (mata el spam infinito).

## 8. Usuarios web, sesiones, auditoría

```sql
-- Login por EMAIL CORPORATIVO (decisión 2026-08-16). usuario ≠ empleado (ADR-009).
CREATE TABLE usuario(
    id            bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empresa_id    bigint NOT NULL REFERENCES empresa(id),
    email         citext NOT NULL,               -- juan.perez@gemmatex.com.bo
    password_hash text NOT NULL,                 -- argon2id
    rol           text NOT NULL CHECK (rol IN ('trabajador','jefe_area','rrhh','admin')),
    empleado_id   bigint REFERENCES empleado(id),-- NULL si es solo staff web
    nombre_completo text,
    activo        boolean NOT NULL DEFAULT true,
    can_edit_marks boolean NOT NULL DEFAULT false,  -- solo relevante para rrhh
    creado        timestamptz NOT NULL DEFAULT now(),
    ultimo_login  timestamptz,
    UNIQUE(empresa_id, email),
    UNIQUE(empleado_id)                          -- 1 cuenta por empleado
);

CREATE TABLE sesion(
    token_hash   text PRIMARY KEY,               -- sha256 del token de la cookie
    usuario_id   bigint NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
    creada       timestamptz NOT NULL DEFAULT now(),
    expira       timestamptz NOT NULL,
    ip           inet,
    user_agent   text
);

CREATE TABLE auditoria(
    id          bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empresa_id  bigint NOT NULL REFERENCES empresa(id),
    usuario_id  bigint REFERENCES usuario(id),
    accion      text NOT NULL,        -- 'marca.crear_manual', 'empleado.editar', ...
    entidad     text,                 -- tabla afectada
    entidad_id  text,
    antes       jsonb,                -- snapshot previo (ediciones)
    despues     jsonb,
    cuando      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_auditoria_empresa_cuando ON auditoria(empresa_id, cuando);
```

## 9. Notificaciones (outbox) y ajustes

```sql
CREATE TABLE notificacion_outbox(
    id          bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empresa_id  bigint NOT NULL REFERENCES empresa(id),
    canal       text NOT NULL CHECK (canal IN ('inapp','email','whatsapp','webhook')),
    usuario_id  bigint REFERENCES usuario(id),   -- destinatario si canal='inapp'
    leida       timestamptz,                     -- solo canal='inapp'
    destinatario text NOT NULL,
    plantilla   text NOT NULL,        -- 'retraso', 'ausencia', 'equipo_offline'
    payload     jsonb NOT NULL,
    estado      text NOT NULL DEFAULT 'pendiente'
                CHECK (estado IN ('pendiente','enviado','error','descartado')),
    intentos    smallint NOT NULL DEFAULT 0,
    creado      timestamptz NOT NULL DEFAULT now(),
    enviado_en  timestamptz,
    ultimo_error text
);

CREATE TABLE ajuste(
    empresa_id  bigint NOT NULL REFERENCES empresa(id),
    clave       text NOT NULL,
    valor       jsonb NOT NULL,
    PRIMARY KEY (empresa_id, clave)
);
```

## 10. Resultados del motor (caché de cálculo)

El motor es puro y recalculable, pero para dashboards rápidos y notificaciones
en vivo se materializa el resultado por jornada:

```sql
CREATE TABLE jornada_calculada(
    id             bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    empresa_id     bigint NOT NULL REFERENCES empresa(id),
    empleado_id    bigint NOT NULL REFERENCES empleado(id),
    fecha_operativa date NOT NULL,               -- día de la jornada (no del reloj)
    turno_id       bigint REFERENCES turno(id),
    laborable      boolean NOT NULL,
    feriado        boolean NOT NULL DEFAULT false,
    permiso_id     bigint REFERENCES permiso(id),
    detalle        jsonb NOT NULL,               -- bloques, marcas asignadas, huérfanas
    retraso_min    integer NOT NULL DEFAULT 0,
    salida_temprano_min integer NOT NULL DEFAULT 0,
    almuerzo_exceso_min integer NOT NULL DEFAULT 0,
    horas_trabajadas numeric(5,2) NOT NULL DEFAULT 0,
    horas_esperadas  numeric(5,2) NOT NULL DEFAULT 0,
    extras_horas     numeric(5,2) NOT NULL DEFAULT 0,
    revisar        boolean NOT NULL DEFAULT false,
    motor_version  smallint NOT NULL,            -- con qué reglas se calculó
    calculada      timestamptz NOT NULL DEFAULT now(),
    UNIQUE(empleado_id, fecha_operativa)
);
```

- Se recalcula al ingerir marcas de esa jornada, al editar marcas manuales, o
  en batch (`cli.py recalcular --desde --hasta`).
- Los reportes leen de aquí; si `motor_version` cambió, se recalcula lazy.
- Es **caché**: borrarla entera y recalcular siempre es seguro.

---

## Diagrama resumido

```
empresa ─┬─ sucursal ─┬─ dispositivo ──┬─ marcacion ──► empleado ◄── usuario.empleado_id
         │            └─ empleado ─────┤                   │            (login email)
         ├─ area ── area_jefe ──► usuario                  │
         ├─ turno ── turno_bloque      └─ comando_disp.    │
         ├─ horario_semanal ── _dia          empleado_horario
         ├─ patron_rotativo ── _dia          permiso (flujo jefe→rrhh)
         ├─ feriado / regla_tolerancia       jornada_calculada
         ├─ usuario ── sesion / auditoria
         └─ notificacion_outbox / ajuste
```

**Nota in-app:** las notificaciones dentro de la web (badge de bandeja de
permisos, alertas de equipo offline) se leen de `notificacion_outbox` con
`canal='inapp'` — se agrega ese canal al CHECK del § 9.
