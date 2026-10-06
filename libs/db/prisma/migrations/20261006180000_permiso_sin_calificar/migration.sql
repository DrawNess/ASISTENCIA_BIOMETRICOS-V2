-- Solicitudes (ADR-063): la persona pide un "permiso" y RRHH lo califica al aprobar
ALTER TYPE "TipoPermiso" ADD VALUE IF NOT EXISTS 'permiso';

ALTER TABLE "permiso" ADD COLUMN "pista" TEXT;
ALTER TABLE "permiso" ADD COLUMN "tipo_pedido" "TipoPermiso";
