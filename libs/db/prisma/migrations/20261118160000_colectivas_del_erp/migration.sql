-- Vacaciones colectivas aprobadas en el ERP (2026-11-18): la app las registra con el id del
-- ERP ('VC-00001') y sin usuario que las creo.
ALTER TABLE "vacacion_colectiva" ALTER COLUMN "creado_por_id" DROP NOT NULL;
ALTER TABLE "vacacion_colectiva" ADD COLUMN "erp_id" TEXT;
CREATE UNIQUE INDEX "vacacion_colectiva_empresa_id_erp_id_key" ON "vacacion_colectiva"("empresa_id", "erp_id");
