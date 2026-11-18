-- Vacaciones con menos de una semana de anticipacion (2026-11-18): quien pide puede marcarlas
-- como excepcion; la decide su jefe o RR.HH. y queda a la vista al aprobar.
ALTER TABLE "permiso" ADD COLUMN "excepcion_anticipacion" BOOLEAN NOT NULL DEFAULT false;
