-- CreateTable
CREATE TABLE "erp_envio" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "erp_empleado" TEXT NOT NULL,
    "empleado_id" INTEGER,
    "datos" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "estado" TEXT NOT NULL DEFAULT 'pendiente',
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "ultimo_error" TEXT,
    "proximo_intento" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enviado" TIMESTAMPTZ(6),
    "resultado" JSONB,

    CONSTRAINT "erp_envio_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "erp_envio_estado_proximo_intento_idx" ON "erp_envio"("estado", "proximo_intento");

-- CreateIndex
CREATE UNIQUE INDEX "erp_envio_empresa_id_clave_key" ON "erp_envio"("empresa_id", "clave");

