-- Conformidad despues del jefe (ADR-131, 2026-11-27): quien la da, segun el canal de personas del ERP.
ALTER TABLE "erp_vinculo" ADD COLUMN "conformidad_de" TEXT[] DEFAULT ARRAY[]::TEXT[];
