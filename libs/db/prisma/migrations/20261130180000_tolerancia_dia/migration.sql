-- Dias con tolerancia que pone RR.HH. (ADR-134): un paro, una marcha.
CREATE TABLE "tolerancia_dia" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE NOT NULL,
    "motivo" TEXT NOT NULL,
    "minutos" INTEGER,
    "sucursal_ids" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "empleado_ids" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "creado_por_id" INTEGER,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anulada" TIMESTAMPTZ(6),
    "anulada_por_id" INTEGER,

    CONSTRAINT "tolerancia_dia_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "tolerancia_dia_empresa_id_desde_idx" ON "tolerancia_dia"("empresa_id", "desde");

ALTER TABLE "tolerancia_dia" ADD CONSTRAINT "tolerancia_dia_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
