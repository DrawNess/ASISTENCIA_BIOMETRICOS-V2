-- CreateEnum
CREATE TYPE "EstadoAdelanto" AS ENUM ('solicitado', 'aprobado', 'pagado', 'descontado', 'rechazado', 'cancelado', 'anulado');

-- CreateTable
CREATE TABLE "adelanto" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "empleado_id" INTEGER NOT NULL,
    "monto" DECIMAL(12,2) NOT NULL,
    "motivo" TEXT NOT NULL,
    "estado" "EstadoAdelanto" NOT NULL DEFAULT 'solicitado',
    "solicitado_por_id" INTEGER NOT NULL,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resuelto_por_id" INTEGER,
    "resuelto_en" TIMESTAMPTZ(6),
    "rechazo_motivo" TEXT,
    "devuelto" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "pagado_en" TIMESTAMPTZ(6),
    "descontado_en" TIMESTAMPTZ(6),
    "erp_adelanto" TEXT,
    "erp_estado" TEXT,
    "erp_revisado" TIMESTAMPTZ(6),

    CONSTRAINT "adelanto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "adelanto_empresa_id_estado_idx" ON "adelanto"("empresa_id", "estado");

-- CreateIndex
CREATE INDEX "adelanto_empleado_id_idx" ON "adelanto"("empleado_id");

-- AddForeignKey
ALTER TABLE "adelanto" ADD CONSTRAINT "adelanto_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adelanto" ADD CONSTRAINT "adelanto_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adelanto" ADD CONSTRAINT "adelanto_solicitado_por_id_fkey" FOREIGN KEY ("solicitado_por_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adelanto" ADD CONSTRAINT "adelanto_resuelto_por_id_fkey" FOREIGN KEY ("resuelto_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

