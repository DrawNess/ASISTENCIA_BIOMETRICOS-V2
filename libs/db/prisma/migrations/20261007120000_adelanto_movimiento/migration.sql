-- El estado de cuenta de anticipos y prestamos (ADR-064)
-- CreateTable
CREATE TABLE "adelanto_movimiento" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "adelanto_id" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "fecha" TIMESTAMPTZ(6) NOT NULL,
    "monto" DECIMAL(12,2) NOT NULL,
    "mes" TEXT,
    "documento" TEXT,
    "detalle" TEXT,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "adelanto_movimiento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "adelanto_movimiento_empresa_id_adelanto_id_idx" ON "adelanto_movimiento"("empresa_id", "adelanto_id");

-- CreateIndex
CREATE UNIQUE INDEX "adelanto_movimiento_adelanto_id_clave_key" ON "adelanto_movimiento"("adelanto_id", "clave");

-- AddForeignKey
ALTER TABLE "adelanto_movimiento" ADD CONSTRAINT "adelanto_movimiento_adelanto_id_fkey" FOREIGN KEY ("adelanto_id") REFERENCES "adelanto"("id") ON DELETE CASCADE ON UPDATE CASCADE;

