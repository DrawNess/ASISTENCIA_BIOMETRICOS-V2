-- Datos inventados SOLO PARA DESARROLLO (ADR-022): fechas de ingreso de todo
-- tipo, genero, salario y algunos movimientos de vacacion, para ver el modulo
-- con numeros antes de que RRHH importe los reales. Es idempotente: no pisa
-- un dato que ya este cargado.
--
--   docker compose -f docker/compose.yml exec -T db psql -U asistencia -d asistencia < scripts/dev/seed-vacaciones.sql

BEGIN;

-- 1. Ficha: ingreso, genero, salario, cargo (solo donde falte)
WITH base AS (
  SELECT e.id,
         (e.id * 7919) % 100 AS r,
         COALESCE(a.nombre, 'Sin area') AS area
  FROM empleado e
  LEFT JOIN area a ON a.id = e.area_id
  WHERE e.activo
), calc AS (
  SELECT id, area, r,
    -- 15 % con menos de un anio, 40 % entre 1 y 5, 25 % entre 5 y 10, 20 % mas de 10
    CASE
      WHEN r < 15 THEN CURRENT_DATE - ((r * 20 + 30) || ' days')::interval
      WHEN r < 55 THEN CURRENT_DATE - (((r - 15) * 36 + 380) || ' days')::interval
      WHEN r < 80 THEN CURRENT_DATE - (((r - 55) * 73 + 1830) || ' days')::interval
      ELSE            CURRENT_DATE - (((r - 80) * 180 + 3660) || ' days')::interval
    END AS ingreso,
    CASE WHEN r % 17 = 0 THEN 'otro'::"Genero"
         WHEN id % 2 = 0 THEN 'femenino'::"Genero" ELSE 'masculino'::"Genero" END AS genero,
    (CASE area
       WHEN 'COMERCIAL' THEN 4200 WHEN 'CONTABILIDAD' THEN 5600 WHEN 'MARKETING' THEN 5100
       WHEN 'OPERACIONES' THEN 4800 WHEN 'TIENDA' THEN 3400 WHEN 'SOPORTE' THEN 4500
       WHEN 'ALMACEN PRINCIPAL' THEN 3600 WHEN 'Administracion' THEN 7500
       ELSE 3800 END
     + (r % 9) * 150
     -- una brecha inventada para que el reporte tenga algo que mostrar
     + CASE WHEN id % 2 = 0 THEN 0 ELSE 350 END)::numeric(12,2) AS salario,
    CASE area
      WHEN 'COMERCIAL' THEN (ARRAY['Vendedor','Vendedor','Supervisor de ventas'])[1 + r % 3]
      WHEN 'CONTABILIDAD' THEN (ARRAY['Auxiliar contable','Contador'])[1 + r % 2]
      WHEN 'MARKETING' THEN (ARRAY['Disenador','Community manager'])[1 + r % 2]
      WHEN 'TIENDA' THEN 'Atencion en tienda'
      WHEN 'SOPORTE' THEN 'Tecnico de soporte'
      WHEN 'ALMACEN PRINCIPAL' THEN (ARRAY['Almacenero','Encargado de almacen'])[1 + r % 2]
      WHEN 'OPERACIONES' THEN 'Operador'
      WHEN 'Administracion' THEN 'Administrador'
      ELSE (ARRAY['Auxiliar','Chofer','Vendedor'])[1 + r % 3]
    END AS cargo
  FROM base
)
INSERT INTO empleado_ficha (empleado_id, fecha_ingreso, genero, salario_basico, cargo, creado, actualizado)
SELECT id, ingreso::date, genero, salario, cargo, now(), now() FROM calc
ON CONFLICT (empleado_id) DO UPDATE SET
  fecha_ingreso  = COALESCE(empleado_ficha.fecha_ingreso, EXCLUDED.fecha_ingreso),
  genero         = COALESCE(empleado_ficha.genero, EXCLUDED.genero),
  salario_basico = COALESCE(empleado_ficha.salario_basico, EXCLUDED.salario_basico),
  cargo          = COALESCE(empleado_ficha.cargo, EXCLUDED.cargo),
  actualizado    = now();

-- 2. Vacaciones tomadas antes del sistema: casi todos los que tienen mas de un
--    anio ya usaron entre el 60 % y el 90 % de lo ganado (asi los saldos se
--    parecen a los reales y no salen 400 dias acumulados).
DELETE FROM vacacion_ajuste WHERE motivo LIKE '%(dato de prueba)%';
INSERT INTO vacacion_ajuste (empresa_id, empleado_id, gestion, dias, tipo, motivo, usuario_id)
SELECT e.empresa_id, e.id,
       NULL,
       -floor(
         (15 * least(anios, 4) + 20 * greatest(0, least(anios, 9) - 4) + 30 * greatest(0, anios - 9))
         * (0.6 + (e.id % 4) * 0.1)
       ),
       'tomada_previa',
       'Vacaciones tomadas antes del sistema, total acumulado (dato de prueba)',
       (SELECT id FROM usuario WHERE rol = 'rrhh' ORDER BY id LIMIT 1)
FROM empleado e
JOIN empleado_ficha f ON f.empleado_id = e.id
CROSS JOIN LATERAL (SELECT extract(year FROM age(CURRENT_DATE, f.fecha_ingreso))::int AS anios) a
WHERE e.activo AND anios >= 1 AND (e.id * 7) % 5 <> 0;

-- 3. Tres permisos "a cuenta de vacacion" ya aprobados, en fechas pasadas de este anio
INSERT INTO permiso (empresa_id, empleado_id, tipo, fecha_desde, fecha_hasta, medio_dia, motivo, estado,
                     solicitado_por_id, aprobado_rrhh_por_id, aprobado_rrhh_en, creado)
SELECT e.empresa_id, e.id, 'a_cuenta_vacacion',
       (date_trunc('month', CURRENT_DATE) - interval '2 months' + ((e.id % 10) || ' days')::interval)::date,
       (date_trunc('month', CURRENT_DATE) - interval '2 months' + ((e.id % 10 + 2) || ' days')::interval)::date,
       false,
       'Tramite personal, a cuenta de vacacion (dato de prueba)',
       'aprobado',
       (SELECT id FROM usuario WHERE rol = 'rrhh' ORDER BY id LIMIT 1),
       (SELECT id FROM usuario WHERE rol = 'rrhh' ORDER BY id LIMIT 1),
       now() - interval '70 days',
       now() - interval '72 days'
FROM empleado e
JOIN empleado_ficha f ON f.empleado_id = e.id
WHERE e.activo AND f.fecha_ingreso < CURRENT_DATE - interval '1 year'
  AND NOT EXISTS (SELECT 1 FROM permiso p WHERE p.empleado_id = e.id AND p.tipo = 'a_cuenta_vacacion')
ORDER BY (e.id * 17) % 23
LIMIT 3;

COMMIT;

SELECT count(*) AS activos, count(f.fecha_ingreso) AS con_ingreso, count(f.genero) AS con_genero,
       count(f.salario_basico) AS con_salario
FROM empleado e LEFT JOIN empleado_ficha f ON f.empleado_id = e.id WHERE e.activo;
SELECT tipo, count(*) FROM vacacion_ajuste GROUP BY 1;
SELECT tipo, estado, count(*) FROM permiso WHERE tipo IN ('vacacion','a_cuenta_vacacion') GROUP BY 1,2;
