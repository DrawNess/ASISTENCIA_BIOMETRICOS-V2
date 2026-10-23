-- Cambio de clave obligatorio al primer ingreso (ADR-093).
ALTER TABLE "usuario" ADD COLUMN "debe_cambiar_clave" BOOLEAN NOT NULL DEFAULT false;
-- Las cuentas que nunca entraron tienen la clave inicial que les dio el admin: la cambian al entrar.
UPDATE "usuario" SET "debe_cambiar_clave" = true WHERE "ultimo_login" IS NULL;
