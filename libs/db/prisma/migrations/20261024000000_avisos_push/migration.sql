-- Avisos por push que cada persona puede apagar en la app (ADR-092); NULL = todos prendidos.
ALTER TABLE "usuario" ADD COLUMN "avisos_push" JSONB;
