-- CreateTable
CREATE TABLE "erp_permiso" (
    "permiso_id" INTEGER NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "empleado_id" INTEGER NOT NULL,
    "erp_empleado" TEXT NOT NULL,
    "erp_licencia" TEXT,
    "huella" TEXT NOT NULL,
    "datos" JSONB NOT NULL,
    "estado" TEXT NOT NULL,
    "ultimo_error" TEXT,
    "enviada" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "erp_permiso_pkey" PRIMARY KEY ("permiso_id")
);

-- CreateIndex
CREATE INDEX "erp_permiso_empresa_id_estado_idx" ON "erp_permiso"("empresa_id", "estado");

