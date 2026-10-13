-- CreateEnum
CREATE TYPE "EstadoHoraExtra" AS ENUM ('solicitada', 'aprobada', 'rechazada', 'cancelada');

-- CreateTable
CREATE TABLE "hora_extra" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "empleado_id" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "tipo" TEXT NOT NULL,
    "factor" DECIMAL(4,2) NOT NULL,
    "horas_marcadas" DECIMAL(5,2) NOT NULL,
    "horas_pedidas" DECIMAL(5,2) NOT NULL,
    "horas_aprobadas" DECIMAL(5,2),
    "motivo" TEXT NOT NULL,
    "nota" TEXT,
    "estado" "EstadoHoraExtra" NOT NULL DEFAULT 'solicitada',
    "rechazo_motivo" TEXT,
    "sueldo_base" DECIMAL(12,2),
    "monto_estimado" DECIMAL(12,2),
    "solicitado_por_id" INTEGER NOT NULL,
    "resuelto_por_id" INTEGER,
    "resuelto_en" TIMESTAMPTZ(6),
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hora_extra_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "hora_extra_empresa_id_fecha_idx" ON "hora_extra"("empresa_id", "fecha");

-- CreateIndex
CREATE INDEX "hora_extra_empleado_id_fecha_idx" ON "hora_extra"("empleado_id", "fecha");

-- CreateIndex
CREATE INDEX "hora_extra_empresa_id_estado_idx" ON "hora_extra"("empresa_id", "estado");

-- AddForeignKey
ALTER TABLE "hora_extra" ADD CONSTRAINT "hora_extra_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hora_extra" ADD CONSTRAINT "hora_extra_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hora_extra" ADD CONSTRAINT "hora_extra_solicitado_por_id_fkey" FOREIGN KEY ("solicitado_por_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hora_extra" ADD CONSTRAINT "hora_extra_resuelto_por_id_fkey" FOREIGN KEY ("resuelto_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

