-- Visto bueno antes del jefe (ADR-097): quien coordina la sede de quien pide.
ALTER TYPE "EtapaRechazo" ADD VALUE 'visto_bueno';

ALTER TABLE "permiso" ADD COLUMN "visto_bueno_usuario_ids" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN "visto_bueno_via" TEXT,
ADD COLUMN "visto_bueno_por_id" INTEGER,
ADD COLUMN "visto_bueno_en" TIMESTAMPTZ(6);

ALTER TABLE "permiso" ADD CONSTRAINT "permiso_visto_bueno_por_id_fkey" FOREIGN KEY ("visto_bueno_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
