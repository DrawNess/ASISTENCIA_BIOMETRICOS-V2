-- AlterTable
ALTER TABLE "permiso" ADD COLUMN     "aprobador_area_id" INTEGER;

-- AddForeignKey
ALTER TABLE "permiso" ADD CONSTRAINT "permiso_aprobador_area_id_fkey" FOREIGN KEY ("aprobador_area_id") REFERENCES "area"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Los permisos que todavia esperan al jefe reciben el area que les toca:
-- la propia o la madre mas cercana con jefe (ADR-023). Los cerrados quedan
-- en null: ya no importa.
UPDATE "permiso" p SET "aprobador_area_id" = c.id
FROM "empleado" e, LATERAL (
  WITH RECURSIVE cadena AS (
    SELECT a.id, a.padre_id, 0 AS nivel FROM "area" a WHERE a.id = e.area_id
    UNION ALL
    SELECT a.id, a.padre_id, c.nivel + 1 FROM "area" a JOIN cadena c ON a.id = c.padre_id WHERE c.nivel < 20
  )
  SELECT c.id FROM cadena c
  WHERE EXISTS (SELECT 1 FROM "area_jefe" j WHERE j.area_id = c.id)
  ORDER BY c.nivel LIMIT 1
) c
WHERE e.id = p.empleado_id AND p.estado = 'solicitado';
