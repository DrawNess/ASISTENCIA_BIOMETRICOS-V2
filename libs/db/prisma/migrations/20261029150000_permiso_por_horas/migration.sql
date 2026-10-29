-- Permiso por horas y mitad del medio día (ADR-096).
-- Los permisos de antes quedan como estaban: sin horas y con el medio día cubriendo el día entero.
ALTER TABLE "permiso" ADD COLUMN "mitad" TEXT;
ALTER TABLE "permiso" ADD COLUMN "hora_desde" TEXT;
ALTER TABLE "permiso" ADD COLUMN "hora_hasta" TEXT;
ALTER TABLE "permiso" ADD COLUMN "minutos" INTEGER;
ALTER TABLE "vacacion_colectiva" ADD COLUMN "mitad" TEXT;
-- Las horas sin goce del mes van a la planilla del ERP (contrato E7): lo mandado, para saber si cambió.
ALTER TABLE "descuento_mes" ADD COLUMN "huella" TEXT;
