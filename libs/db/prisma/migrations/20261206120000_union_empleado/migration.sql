-- ADR-139: unir dos registros de la misma persona (traslados)
ALTER TABLE "empleado" ADD COLUMN "unido_a_id" INTEGER;
ALTER TABLE "empleado" ADD CONSTRAINT "empleado_unido_a_id_fkey" FOREIGN KEY ("unido_a_id") REFERENCES "empleado"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "union_empleado" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "principal_id" INTEGER NOT NULL,
    "unido_id" INTEGER NOT NULL,
    "movidos" JSONB NOT NULL,
    "por_id" INTEGER,
    "cuando" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "separado" TIMESTAMPTZ(6),
    "separado_por_id" INTEGER,
    CONSTRAINT "union_empleado_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "union_empleado_empresa_id_principal_id_idx" ON "union_empleado"("empresa_id", "principal_id");
CREATE INDEX "union_empleado_unido_id_idx" ON "union_empleado"("unido_id");
