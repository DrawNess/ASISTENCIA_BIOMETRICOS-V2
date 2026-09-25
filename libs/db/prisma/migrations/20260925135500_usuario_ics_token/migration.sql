-- Enlace privado para suscribir la agenda al celular (ADR-027)
ALTER TABLE "usuario" ADD COLUMN "ics_token" TEXT;
CREATE UNIQUE INDEX "usuario_ics_token_key" ON "usuario"("ics_token");
