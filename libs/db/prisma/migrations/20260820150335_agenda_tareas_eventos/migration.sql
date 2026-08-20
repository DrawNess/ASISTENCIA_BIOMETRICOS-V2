-- CreateEnum
CREATE TYPE "EstadoTarea" AS ENUM ('pendiente', 'completada', 'cancelada');

-- CreateEnum
CREATE TYPE "PrioridadTarea" AS ENUM ('baja', 'media', 'alta', 'urgente');

-- CreateEnum
CREATE TYPE "TipoEvento" AS ENUM ('reunion', 'capacitacion', 'entrega', 'otro');

-- CreateEnum
CREATE TYPE "RespuestaEvento" AS ENUM ('pendiente', 'acepta', 'rechaza');

-- CreateTable
CREATE TABLE "tarea" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "titulo" TEXT NOT NULL,
    "descripcion" TEXT,
    "prioridad" "PrioridadTarea" NOT NULL DEFAULT 'media',
    "estado" "EstadoTarea" NOT NULL DEFAULT 'pendiente',
    "fecha_limite" DATE,
    "asignado_id" INTEGER NOT NULL,
    "creada_por_id" INTEGER NOT NULL,
    "area_id" INTEGER,
    "pomodoros" INTEGER NOT NULL DEFAULT 0,
    "completada_en" TIMESTAMPTZ(6),
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "tarea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evento" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "titulo" TEXT NOT NULL,
    "descripcion" TEXT,
    "lugar" TEXT,
    "tipo" "TipoEvento" NOT NULL DEFAULT 'reunion',
    "inicia" TIMESTAMPTZ(6) NOT NULL,
    "termina" TIMESTAMPTZ(6) NOT NULL,
    "todo_el_dia" BOOLEAN NOT NULL DEFAULT false,
    "area_id" INTEGER,
    "creado_por_id" INTEGER NOT NULL,
    "cancelado" BOOLEAN NOT NULL DEFAULT false,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "evento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evento_participante" (
    "evento_id" INTEGER NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "respuesta" "RespuestaEvento" NOT NULL DEFAULT 'pendiente',

    CONSTRAINT "evento_participante_pkey" PRIMARY KEY ("evento_id","usuario_id")
);

-- CreateIndex
CREATE INDEX "tarea_empresa_id_asignado_id_estado_idx" ON "tarea"("empresa_id", "asignado_id", "estado");

-- CreateIndex
CREATE INDEX "tarea_empresa_id_fecha_limite_idx" ON "tarea"("empresa_id", "fecha_limite");

-- CreateIndex
CREATE INDEX "tarea_empresa_id_area_id_estado_idx" ON "tarea"("empresa_id", "area_id", "estado");

-- CreateIndex
CREATE INDEX "evento_empresa_id_inicia_idx" ON "evento"("empresa_id", "inicia");

-- CreateIndex
CREATE INDEX "evento_participante_usuario_id_idx" ON "evento_participante"("usuario_id");

-- AddForeignKey
ALTER TABLE "tarea" ADD CONSTRAINT "tarea_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tarea" ADD CONSTRAINT "tarea_asignado_id_fkey" FOREIGN KEY ("asignado_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tarea" ADD CONSTRAINT "tarea_creada_por_id_fkey" FOREIGN KEY ("creada_por_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tarea" ADD CONSTRAINT "tarea_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "area"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evento" ADD CONSTRAINT "evento_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evento" ADD CONSTRAINT "evento_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evento" ADD CONSTRAINT "evento_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "area"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evento_participante" ADD CONSTRAINT "evento_participante_evento_id_fkey" FOREIGN KEY ("evento_id") REFERENCES "evento"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evento_participante" ADD CONSTRAINT "evento_participante_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;
