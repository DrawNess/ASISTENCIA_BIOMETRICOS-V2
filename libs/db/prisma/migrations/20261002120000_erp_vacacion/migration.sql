-- CreateTable
CREATE TABLE "erp_vacacion" (
    "empresa_id" INTEGER NOT NULL,
    "erp_empleado" TEXT NOT NULL,
    "erp_asignacion" TEXT,
    "desde" DATE,
    "dias" DOUBLE PRECISION,
    "huella" TEXT,
    "estado" TEXT NOT NULL,
    "ultimo_error" TEXT,
    "actualizada" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "erp_vacacion_pkey" PRIMARY KEY ("empresa_id","erp_empleado")
);

-- CreateIndex
CREATE INDEX "erp_vacacion_empresa_id_estado_idx" ON "erp_vacacion"("empresa_id", "estado");

