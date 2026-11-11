-- Los dias de vacacion cambiados por descuentos en un acuerdo del ERP (ADR-112).
ALTER TYPE "VacacionAjusteTipo" ADD VALUE 'canje_descuento';
ALTER TABLE "vacacion_ajuste" ADD COLUMN "referencia" TEXT;
ALTER TABLE "vacacion_ajuste" ALTER COLUMN "usuario_id" DROP NOT NULL;
CREATE UNIQUE INDEX "vacacion_ajuste_empresa_id_referencia_key" ON "vacacion_ajuste"("empresa_id", "referencia");
