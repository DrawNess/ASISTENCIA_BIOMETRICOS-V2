-- CreateEnum
CREATE TYPE "RolUsuario" AS ENUM ('trabajador', 'jefe_area', 'rrhh', 'admin');

-- CreateEnum
CREATE TYPE "OrigenMarcacion" AS ENUM ('biometrico', 'manual', 'api');

-- CreateEnum
CREATE TYPE "EstadoDispositivo" AS ENUM ('nunca_visto', 'online', 'offline');

-- CreateEnum
CREATE TYPE "EstadoComando" AS ENUM ('pendiente', 'entregado', 'ack_ok', 'ack_error', 'expirado');

-- CreateEnum
CREATE TYPE "TipoPermiso" AS ENUM ('vacacion', 'licencia_medica', 'permiso_goce', 'permiso_sin_goce', 'otro');

-- CreateEnum
CREATE TYPE "EstadoPermiso" AS ENUM ('solicitado', 'aprobado_jefe', 'aprobado', 'rechazado', 'cancelado');

-- CreateEnum
CREATE TYPE "EtapaRechazo" AS ENUM ('jefe', 'rrhh');

-- CreateEnum
CREATE TYPE "AmbitoTolerancia" AS ENUM ('empresa', 'sucursal', 'empleado');

-- CreateEnum
CREATE TYPE "CanalNotificacion" AS ENUM ('inapp', 'email', 'whatsapp', 'webhook');

-- CreateEnum
CREATE TYPE "EstadoNotificacion" AS ENUM ('pendiente', 'enviado', 'error', 'descartado');

-- CreateTable
CREATE TABLE "empresa" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'America/La_Paz',
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "branding" JSONB NOT NULL DEFAULT '{}',
    "creada" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "empresa_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sucursal" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "timezone" TEXT,
    "color" TEXT,
    "horario_semanal_id" INTEGER,

    CONSTRAINT "sucursal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "area" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "color" TEXT,

    CONSTRAINT "area_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "area_jefe" (
    "area_id" INTEGER NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "es_suplente" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "area_jefe_pkey" PRIMARY KEY ("area_id","usuario_id")
);

-- CreateTable
CREATE TABLE "dispositivo" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "sucursal_id" INTEGER NOT NULL,
    "sn" TEXT NOT NULL,
    "alias" TEXT,
    "autorizado" BOOLEAN NOT NULL DEFAULT true,
    "primera_vez" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultima_vez" TIMESTAMPTZ(6),
    "ultimo_getrequest" TIMESTAMPTZ(6),
    "estado" "EstadoDispositivo" NOT NULL DEFAULT 'nunca_visto',
    "info" JSONB NOT NULL DEFAULT '{}',
    "clock_offset_s" INTEGER,
    "horario_semanal_id" INTEGER,

    CONSTRAINT "dispositivo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "empleado" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "sucursal_id" INTEGER NOT NULL,
    "pin" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "area_id" INTEGER,
    "dispositivo_habitual_id" INTEGER,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "observaciones" TEXT,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "empleado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marcacion" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "dispositivo_id" INTEGER,
    "empleado_id" INTEGER,
    "pin_raw" TEXT NOT NULL,
    "punch_time" TIMESTAMPTZ(6) NOT NULL,
    "punch_local" TIMESTAMP(6) NOT NULL,
    "status" INTEGER,
    "verify" INTEGER,
    "origen" "OrigenMarcacion" NOT NULL DEFAULT 'biometrico',
    "motivo" TEXT,
    "creado_por_id" INTEGER,
    "recibida" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "raw" TEXT,

    CONSTRAINT "marcacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "turno" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "turno_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "turno_bloque" (
    "id" SERIAL NOT NULL,
    "turno_id" INTEGER NOT NULL,
    "orden" INTEGER NOT NULL,
    "hora_inicio" TEXT NOT NULL,
    "hora_fin" TEXT NOT NULL,

    CONSTRAINT "turno_bloque_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "horario_semanal" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "es_default" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "horario_semanal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "horario_semanal_dia" (
    "horario_id" INTEGER NOT NULL,
    "dia_semana" INTEGER NOT NULL,
    "turno_id" INTEGER,

    CONSTRAINT "horario_semanal_dia_pkey" PRIMARY KEY ("horario_id","dia_semana")
);

-- CreateTable
CREATE TABLE "patron_rotativo" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "largo_dias" INTEGER NOT NULL,

    CONSTRAINT "patron_rotativo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "patron_rotativo_dia" (
    "patron_id" INTEGER NOT NULL,
    "indice" INTEGER NOT NULL,
    "turno_id" INTEGER,

    CONSTRAINT "patron_rotativo_dia_pkey" PRIMARY KEY ("patron_id","indice")
);

-- CreateTable
CREATE TABLE "empleado_horario" (
    "id" SERIAL NOT NULL,
    "empleado_id" INTEGER NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE,
    "horario_id" INTEGER,
    "patron_id" INTEGER,
    "patron_ancla" DATE,

    CONSTRAINT "empleado_horario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "regla_tolerancia" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "ambito" "AmbitoTolerancia" NOT NULL,
    "sucursal_id" INTEGER,
    "empleado_id" INTEGER,
    "vigente_desde" DATE,
    "vigente_hasta" DATE,
    "entrada_min" INTEGER NOT NULL DEFAULT 5,
    "almuerzo_min" INTEGER NOT NULL DEFAULT 0,
    "ventana_entrada_min" INTEGER NOT NULL DEFAULT 180,
    "ventana_almuerzo_min" INTEGER NOT NULL DEFAULT 90,
    "ventana_salida_min" INTEGER NOT NULL DEFAULT 180,

    CONSTRAINT "regla_tolerancia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feriado" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "nombre" TEXT NOT NULL,
    "recargo" DECIMAL(3,1) NOT NULL DEFAULT 2.0,

    CONSTRAINT "feriado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permiso" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "empleado_id" INTEGER NOT NULL,
    "tipo" "TipoPermiso" NOT NULL,
    "fecha_desde" DATE NOT NULL,
    "fecha_hasta" DATE NOT NULL,
    "medio_dia" BOOLEAN NOT NULL DEFAULT false,
    "motivo" TEXT NOT NULL,
    "estado" "EstadoPermiso" NOT NULL DEFAULT 'solicitado',
    "etapa_rechazo" "EtapaRechazo",
    "rechazo_motivo" TEXT,
    "solicitado_por_id" INTEGER NOT NULL,
    "aprobado_jefe_por_id" INTEGER,
    "aprobado_jefe_en" TIMESTAMPTZ(6),
    "aprobado_rrhh_por_id" INTEGER,
    "aprobado_rrhh_en" TIMESTAMPTZ(6),
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permiso_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comando_dispositivo" (
    "id" SERIAL NOT NULL,
    "dispositivo_id" INTEGER NOT NULL,
    "cmd" TEXT NOT NULL,
    "estado" "EstadoComando" NOT NULL DEFAULT 'pendiente',
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado_por_id" INTEGER,
    "entregado_en" TIMESTAMPTZ(6),
    "ack_en" TIMESTAMPTZ(6),
    "ack_return" TEXT,
    "contexto" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "comando_dispositivo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuario" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "rol" "RolUsuario" NOT NULL,
    "empleado_id" INTEGER,
    "nombre_completo" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "can_edit_marks" BOOLEAN NOT NULL DEFAULT false,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimo_login" TIMESTAMPTZ(6),

    CONSTRAINT "usuario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sesion" (
    "token_hash" TEXT NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "creada" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expira" TIMESTAMPTZ(6) NOT NULL,
    "ip" TEXT,
    "user_agent" TEXT,

    CONSTRAINT "sesion_pkey" PRIMARY KEY ("token_hash")
);

-- CreateTable
CREATE TABLE "auditoria" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "usuario_id" INTEGER,
    "accion" TEXT NOT NULL,
    "entidad" TEXT,
    "entidad_id" TEXT,
    "antes" JSONB,
    "despues" JSONB,
    "cuando" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auditoria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notificacion_outbox" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "canal" "CanalNotificacion" NOT NULL,
    "usuario_id" INTEGER,
    "destinatario" TEXT NOT NULL,
    "plantilla" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "estado" "EstadoNotificacion" NOT NULL DEFAULT 'pendiente',
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enviado_en" TIMESTAMPTZ(6),
    "leida" TIMESTAMPTZ(6),
    "ultimo_error" TEXT,

    CONSTRAINT "notificacion_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ajuste" (
    "empresa_id" INTEGER NOT NULL,
    "clave" TEXT NOT NULL,
    "valor" JSONB NOT NULL,

    CONSTRAINT "ajuste_pkey" PRIMARY KEY ("empresa_id","clave")
);

-- CreateTable
CREATE TABLE "jornada_calculada" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "empleado_id" INTEGER NOT NULL,
    "fecha_operativa" DATE NOT NULL,
    "turno_id" INTEGER,
    "laborable" BOOLEAN NOT NULL,
    "feriado" BOOLEAN NOT NULL DEFAULT false,
    "permiso_id" INTEGER,
    "detalle" JSONB NOT NULL,
    "retraso_min" INTEGER NOT NULL DEFAULT 0,
    "salida_temprano_min" INTEGER NOT NULL DEFAULT 0,
    "almuerzo_exceso_min" INTEGER NOT NULL DEFAULT 0,
    "horas_trabajadas" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "horas_esperadas" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "extras_horas" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "revisar" BOOLEAN NOT NULL DEFAULT false,
    "motor_version" INTEGER NOT NULL,
    "calculada" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jornada_calculada_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "empresa_slug_key" ON "empresa"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "sucursal_empresa_id_codigo_key" ON "sucursal"("empresa_id", "codigo");

-- CreateIndex
CREATE UNIQUE INDEX "area_empresa_id_nombre_key" ON "area"("empresa_id", "nombre");

-- CreateIndex
CREATE UNIQUE INDEX "dispositivo_sn_key" ON "dispositivo"("sn");

-- CreateIndex
CREATE UNIQUE INDEX "empleado_empresa_id_sucursal_id_pin_key" ON "empleado"("empresa_id", "sucursal_id", "pin");

-- CreateIndex
CREATE INDEX "marcacion_empleado_id_punch_local_idx" ON "marcacion"("empleado_id", "punch_local");

-- CreateIndex
CREATE INDEX "marcacion_empresa_id_punch_local_idx" ON "marcacion"("empresa_id", "punch_local");

-- CreateIndex
CREATE UNIQUE INDEX "marcacion_dispositivo_id_pin_raw_punch_time_key" ON "marcacion"("dispositivo_id", "pin_raw", "punch_time");

-- CreateIndex
CREATE UNIQUE INDEX "turno_bloque_turno_id_orden_key" ON "turno_bloque"("turno_id", "orden");

-- CreateIndex
CREATE INDEX "empleado_horario_empleado_id_desde_idx" ON "empleado_horario"("empleado_id", "desde");

-- CreateIndex
CREATE UNIQUE INDEX "feriado_empresa_id_fecha_key" ON "feriado"("empresa_id", "fecha");

-- CreateIndex
CREATE INDEX "permiso_empresa_id_estado_idx" ON "permiso"("empresa_id", "estado");

-- CreateIndex
CREATE INDEX "permiso_empleado_id_fecha_desde_idx" ON "permiso"("empleado_id", "fecha_desde");

-- CreateIndex
CREATE INDEX "comando_dispositivo_dispositivo_id_estado_idx" ON "comando_dispositivo"("dispositivo_id", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "usuario_empleado_id_key" ON "usuario"("empleado_id");

-- CreateIndex
CREATE UNIQUE INDEX "usuario_empresa_id_email_key" ON "usuario"("empresa_id", "email");

-- CreateIndex
CREATE INDEX "sesion_usuario_id_idx" ON "sesion"("usuario_id");

-- CreateIndex
CREATE INDEX "auditoria_empresa_id_cuando_idx" ON "auditoria"("empresa_id", "cuando");

-- CreateIndex
CREATE INDEX "notificacion_outbox_estado_idx" ON "notificacion_outbox"("estado");

-- CreateIndex
CREATE INDEX "notificacion_outbox_usuario_id_leida_idx" ON "notificacion_outbox"("usuario_id", "leida");

-- CreateIndex
CREATE INDEX "jornada_calculada_empresa_id_fecha_operativa_idx" ON "jornada_calculada"("empresa_id", "fecha_operativa");

-- CreateIndex
CREATE UNIQUE INDEX "jornada_calculada_empleado_id_fecha_operativa_key" ON "jornada_calculada"("empleado_id", "fecha_operativa");

-- AddForeignKey
ALTER TABLE "sucursal" ADD CONSTRAINT "sucursal_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sucursal" ADD CONSTRAINT "sucursal_horario_semanal_id_fkey" FOREIGN KEY ("horario_semanal_id") REFERENCES "horario_semanal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "area" ADD CONSTRAINT "area_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "area_jefe" ADD CONSTRAINT "area_jefe_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "area"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "area_jefe" ADD CONSTRAINT "area_jefe_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispositivo" ADD CONSTRAINT "dispositivo_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispositivo" ADD CONSTRAINT "dispositivo_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispositivo" ADD CONSTRAINT "dispositivo_horario_semanal_id_fkey" FOREIGN KEY ("horario_semanal_id") REFERENCES "horario_semanal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "empleado" ADD CONSTRAINT "empleado_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "empleado" ADD CONSTRAINT "empleado_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursal"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "empleado" ADD CONSTRAINT "empleado_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "area"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "empleado" ADD CONSTRAINT "empleado_dispositivo_habitual_id_fkey" FOREIGN KEY ("dispositivo_habitual_id") REFERENCES "dispositivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marcacion" ADD CONSTRAINT "marcacion_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marcacion" ADD CONSTRAINT "marcacion_dispositivo_id_fkey" FOREIGN KEY ("dispositivo_id") REFERENCES "dispositivo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marcacion" ADD CONSTRAINT "marcacion_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marcacion" ADD CONSTRAINT "marcacion_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "turno" ADD CONSTRAINT "turno_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "turno_bloque" ADD CONSTRAINT "turno_bloque_turno_id_fkey" FOREIGN KEY ("turno_id") REFERENCES "turno"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "horario_semanal" ADD CONSTRAINT "horario_semanal_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "horario_semanal_dia" ADD CONSTRAINT "horario_semanal_dia_horario_id_fkey" FOREIGN KEY ("horario_id") REFERENCES "horario_semanal"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "horario_semanal_dia" ADD CONSTRAINT "horario_semanal_dia_turno_id_fkey" FOREIGN KEY ("turno_id") REFERENCES "turno"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patron_rotativo" ADD CONSTRAINT "patron_rotativo_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patron_rotativo_dia" ADD CONSTRAINT "patron_rotativo_dia_patron_id_fkey" FOREIGN KEY ("patron_id") REFERENCES "patron_rotativo"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "patron_rotativo_dia" ADD CONSTRAINT "patron_rotativo_dia_turno_id_fkey" FOREIGN KEY ("turno_id") REFERENCES "turno"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "empleado_horario" ADD CONSTRAINT "empleado_horario_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "empleado_horario" ADD CONSTRAINT "empleado_horario_horario_id_fkey" FOREIGN KEY ("horario_id") REFERENCES "horario_semanal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "empleado_horario" ADD CONSTRAINT "empleado_horario_patron_id_fkey" FOREIGN KEY ("patron_id") REFERENCES "patron_rotativo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "regla_tolerancia" ADD CONSTRAINT "regla_tolerancia_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "regla_tolerancia" ADD CONSTRAINT "regla_tolerancia_sucursal_id_fkey" FOREIGN KEY ("sucursal_id") REFERENCES "sucursal"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "regla_tolerancia" ADD CONSTRAINT "regla_tolerancia_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "feriado" ADD CONSTRAINT "feriado_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permiso" ADD CONSTRAINT "permiso_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permiso" ADD CONSTRAINT "permiso_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permiso" ADD CONSTRAINT "permiso_solicitado_por_id_fkey" FOREIGN KEY ("solicitado_por_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permiso" ADD CONSTRAINT "permiso_aprobado_jefe_por_id_fkey" FOREIGN KEY ("aprobado_jefe_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permiso" ADD CONSTRAINT "permiso_aprobado_rrhh_por_id_fkey" FOREIGN KEY ("aprobado_rrhh_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comando_dispositivo" ADD CONSTRAINT "comando_dispositivo_dispositivo_id_fkey" FOREIGN KEY ("dispositivo_id") REFERENCES "dispositivo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comando_dispositivo" ADD CONSTRAINT "comando_dispositivo_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuario" ADD CONSTRAINT "usuario_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuario" ADD CONSTRAINT "usuario_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sesion" ADD CONSTRAINT "sesion_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auditoria" ADD CONSTRAINT "auditoria_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auditoria" ADD CONSTRAINT "auditoria_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notificacion_outbox" ADD CONSTRAINT "notificacion_outbox_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notificacion_outbox" ADD CONSTRAINT "notificacion_outbox_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ajuste" ADD CONSTRAINT "ajuste_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jornada_calculada" ADD CONSTRAINT "jornada_calculada_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jornada_calculada" ADD CONSTRAINT "jornada_calculada_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jornada_calculada" ADD CONSTRAINT "jornada_calculada_turno_id_fkey" FOREIGN KEY ("turno_id") REFERENCES "turno"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jornada_calculada" ADD CONSTRAINT "jornada_calculada_permiso_id_fkey" FOREIGN KEY ("permiso_id") REFERENCES "permiso"("id") ON DELETE SET NULL ON UPDATE CASCADE;
