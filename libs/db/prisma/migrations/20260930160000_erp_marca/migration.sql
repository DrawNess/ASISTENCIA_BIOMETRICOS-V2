-- CreateTable
CREATE TABLE "erp_marca" (
    "marcacion_id" INTEGER NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "empleado_id" INTEGER NOT NULL,
    "erp_empleado" TEXT NOT NULL,
    "erp_checkin" TEXT,
    "estado" TEXT NOT NULL,
    "ultimo_error" TEXT,
    "enviada" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "erp_marca_pkey" PRIMARY KEY ("marcacion_id")
);

-- CreateIndex
CREATE INDEX "erp_marca_empresa_id_estado_idx" ON "erp_marca"("empresa_id", "estado");

-- CreateIndex
CREATE INDEX "erp_marca_empleado_id_idx" ON "erp_marca"("empleado_id");

-- CreateIndex
CREATE INDEX "erp_marca_erp_checkin_idx" ON "erp_marca"("erp_checkin");

