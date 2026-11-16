-- Los documentos de la empresa que se publican desde el ERP (ADR-117): la app
-- guarda una copia del PDF y la sirve ella. Los subidos en la app quedan igual.
ALTER TYPE "CategoriaDocumento" ADD VALUE 'reglamento';
ALTER TYPE "CategoriaDocumento" ADD VALUE 'procedimiento';
ALTER TABLE "documento" ALTER COLUMN "creado_por_id" DROP NOT NULL;
ALTER TABLE "documento" ADD COLUMN "para_unidades" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "documento" ADD COLUMN "erp_id" TEXT;
ALTER TABLE "documento" ADD COLUMN "erp_sha256" TEXT;
ALTER TABLE "documento" ADD COLUMN "codigo" TEXT;
ALTER TABLE "documento" ADD COLUMN "version" TEXT;
ALTER TABLE "documento" ADD COLUMN "emitido" DATE;
CREATE UNIQUE INDEX "documento_empresa_id_erp_id_key" ON "documento"("empresa_id", "erp_id");
