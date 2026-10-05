-- CreateTable
CREATE TABLE "descuento_mes" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "empleado_id" INTEGER NOT NULL,
    "mes" TEXT NOT NULL,
    "concepto" TEXT NOT NULL,
    "adelanto_id" INTEGER,
    "clave" TEXT NOT NULL,
    "dias_calculados" DECIMAL(5,1),
    "dias_ajuste" DECIMAL(5,1),
    "motivo_ajuste" TEXT,
    "enviado" DECIMAL(12,2),
    "erp_documento" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'pendiente',
    "ultimo_error" TEXT,
    "enviado_en" TIMESTAMPTZ(6),
    "actualizado_por_id" INTEGER,
    "actualizado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "descuento_mes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "descuento_mes_empresa_id_mes_idx" ON "descuento_mes"("empresa_id", "mes");

-- CreateIndex
CREATE UNIQUE INDEX "descuento_mes_empresa_id_clave_key" ON "descuento_mes"("empresa_id", "clave");

-- AddForeignKey
ALTER TABLE "descuento_mes" ADD CONSTRAINT "descuento_mes_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

