-- CreateTable
CREATE TABLE "erp_vinculo" (
    "empleado_id" INTEGER NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "erp_empleado" TEXT,
    "erp_nombre" TEXT,
    "confirmado_por_id" INTEGER,
    "confirmado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "datos_traidos" TIMESTAMPTZ(6),
    "campos_erp" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "erp_vinculo_pkey" PRIMARY KEY ("empleado_id")
);

-- CreateIndex
CREATE INDEX "erp_vinculo_empresa_id_erp_empleado_idx" ON "erp_vinculo"("empresa_id", "erp_empleado");

-- AddForeignKey
ALTER TABLE "erp_vinculo" ADD CONSTRAINT "erp_vinculo_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

