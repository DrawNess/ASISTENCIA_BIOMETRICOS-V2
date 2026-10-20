-- Horas extra: el jefe de area autoriza antes de RRHH (2026-10-20)
ALTER TYPE "EstadoHoraExtra" ADD VALUE 'aprobada_jefe';

ALTER TABLE "hora_extra" ADD COLUMN "aprobada_jefe_por_id" INTEGER,
ADD COLUMN "aprobada_jefe_en" TIMESTAMPTZ(6);

ALTER TABLE "hora_extra" ADD CONSTRAINT "hora_extra_aprobada_jefe_por_id_fkey" FOREIGN KEY ("aprobada_jefe_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
