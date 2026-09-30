-- CreateTable
CREATE TABLE "erp_asistencia" (
    "empresa_id" INTEGER NOT NULL,
    "erp_empleado" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "empleado_ids" INTEGER[],
    "erp_asistencia" TEXT,
    "huella" TEXT NOT NULL,
    "datos" JSONB NOT NULL,
    "estado" TEXT NOT NULL,
    "ultimo_error" TEXT,
    "enviada" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "erp_asistencia_pkey" PRIMARY KEY ("empresa_id","erp_empleado","fecha")
);

-- CreateIndex
CREATE INDEX "erp_asistencia_empresa_id_estado_idx" ON "erp_asistencia"("empresa_id", "estado");

