-- Horarios especiales por fechas que pone RR.HH. (ADR-138): una feria.
CREATE TABLE "horario_especial" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "desde" DATE NOT NULL,
    "hasta" DATE NOT NULL,
    "motivo" TEXT NOT NULL,
    "bloques" JSONB NOT NULL,
    "por_dia" JSONB NOT NULL DEFAULT '{}',
    "empleado_ids" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "creado_por_id" INTEGER,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anulada" TIMESTAMPTZ(6),
    "anulada_por_id" INTEGER,

    CONSTRAINT "horario_especial_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "horario_especial_empresa_id_desde_idx" ON "horario_especial"("empresa_id", "desde");

ALTER TABLE "horario_especial" ADD CONSTRAINT "horario_especial_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
