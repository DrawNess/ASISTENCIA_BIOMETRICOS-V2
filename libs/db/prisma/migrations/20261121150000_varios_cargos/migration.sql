-- Varios cargos por persona (ADR-131, fase 4): sus otros cargos y la aprobacion por grupos.
ALTER TABLE "erp_vinculo" ADD COLUMN "otros_cargos" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "permiso" ADD COLUMN "grupos_aprobacion" JSONB NOT NULL DEFAULT '[]';
