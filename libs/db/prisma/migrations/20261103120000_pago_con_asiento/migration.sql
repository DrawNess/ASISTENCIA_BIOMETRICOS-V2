-- El pago de Tesoreria con su asiento, y la proxima cuota (ADR-101).
-- AlterTable
ALTER TABLE "adelanto" ADD COLUMN     "proxima_cuota_mes" TEXT,
ADD COLUMN     "proxima_cuota_monto" DECIMAL(12,2);

-- AlterTable
ALTER TABLE "adelanto_movimiento" ADD COLUMN     "comprobante" TEXT,
ADD COLUMN     "desde" TEXT,
ADD COLUMN     "referencia" TEXT;
