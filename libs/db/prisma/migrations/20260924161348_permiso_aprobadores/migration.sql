-- AlterTable
ALTER TABLE "permiso" ADD COLUMN     "aprobador_usuario_ids" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "aprobador_via" TEXT;

-- Backfill: lo pendiente sigue con los jefes del area que le toco (ADR-023),
-- asi nadie pierde una solicitud en tramite al cambiar el criterio.
UPDATE "permiso" p SET
  "aprobador_usuario_ids" = COALESCE(ARRAY(SELECT j."usuario_id" FROM "area_jefe" j WHERE j."area_id" = p."aprobador_area_id" ORDER BY j."usuario_id"), '{}'),
  "aprobador_via" = 'Jefe de ' || (SELECT a."nombre" FROM "area" a WHERE a."id" = p."aprobador_area_id")
WHERE p."estado" = 'solicitado' AND p."aprobador_area_id" IS NOT NULL;
