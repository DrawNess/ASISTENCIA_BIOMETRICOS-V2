-- Llaves para que otro sistema (el ERP) lea la app (ADR-118): una por sistema,
-- con su lista de alcances. Del secreto se guarda solo el sha256.
CREATE TABLE "llave_integracion" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "secreto_hash" TEXT NOT NULL,
    "alcances" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "creada" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creada_por_id" INTEGER,
    "expira" TIMESTAMPTZ(6),
    "revocada" TIMESTAMPTZ(6),
    "ultimo_uso" TIMESTAMPTZ(6),
    "usos" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "llave_integracion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "llave_integracion_clave_key" ON "llave_integracion"("clave");
CREATE INDEX "llave_integracion_empresa_id_idx" ON "llave_integracion"("empresa_id");
ALTER TABLE "llave_integracion" ADD CONSTRAINT "llave_integracion_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "llave_integracion" ADD CONSTRAINT "llave_integracion_creada_por_id_fkey" FOREIGN KEY ("creada_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
