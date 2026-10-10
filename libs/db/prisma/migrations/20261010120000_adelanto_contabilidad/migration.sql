-- Lo que dijo contabilidad en el ERP sobre cada anticipo o prestamo (ADR-068)
-- AlterTable
ALTER TABLE "adelanto" ADD COLUMN     "erp_contabilidad" TEXT,
ADD COLUMN     "erp_contabilidad_nota" TEXT;

