-- Organigrama v2 de DESARROLLO (2026-09-24): seis areas debajo de Gerencia
-- General y ningun sub-nivel. Los cargos del catalogo se agrupan por area y
-- uno de ellos es la jefatura (asi el organigrama muestra quien es el
-- responsable y a quien reporta cada area). Corre despues de
-- organigrama-gemmatex.sql. Idempotente.
--
--   docker compose -f docker/compose.yml exec -T db psql -U asistencia -d asistencia < scripts/dev/organigrama-gemmatex-v2.sql
--
-- Los jefes NO se nombran aca: se hacen por la API (quedan auditados).
BEGIN;

-- 1. Recursos Humanos reporta directo a Gerencia General (antes colgaba de
--    Administracion y Finanzas); si no existe, se crea. Va ANTES de vaciar
--    sub-areas, para que no se la lleve el paso 2.
INSERT INTO area (empresa_id, nombre, color, padre_id)
SELECT 1, 'Recursos Humanos', '#b9770e', (SELECT id FROM area WHERE empresa_id = 1 AND nombre = 'Gerencia General')
WHERE NOT EXISTS (SELECT 1 FROM area WHERE empresa_id = 1 AND nombre = 'Recursos Humanos');
UPDATE area SET padre_id = (SELECT id FROM area WHERE empresa_id = 1 AND nombre = 'Gerencia General')
 WHERE empresa_id = 1 AND nombre = 'Recursos Humanos';

-- 2. Las demas sub-areas (nietas de la raiz) se vacian hacia su area madre y se borran.
CREATE TEMP TABLE sub ON COMMIT DROP AS
  SELECT a.id, a.padre_id
  FROM area a JOIN area p ON p.id = a.padre_id
  WHERE a.empresa_id = 1 AND p.padre_id IS NOT NULL;

UPDATE empleado e SET area_id = s.padre_id FROM sub s WHERE e.area_id = s.id;
UPDATE tarea    t SET area_id = s.padre_id FROM sub s WHERE t.area_id = s.id;
UPDATE evento   v SET area_id = s.padre_id FROM sub s WHERE v.area_id = s.id;
UPDATE anuncio  n SET area_id = s.padre_id FROM sub s WHERE n.area_id = s.id;
UPDATE permiso  m SET aprobador_area_id = s.padre_id FROM sub s WHERE m.aprobador_area_id = s.id;
DELETE FROM area_jefe WHERE area_id IN (SELECT id FROM sub);
DELETE FROM area WHERE id IN (SELECT id FROM sub);

-- "Servicio Tecnico" pasa a llamarse "Soporte Tecnico".
UPDATE area SET nombre = 'Soporte Tecnico' WHERE empresa_id = 1 AND nombre = 'Servicio Tecnico';

-- 3. Catalogo de cargos por area (tal cual el organigrama oficial), con su jefatura.
CREATE TEMP TABLE mapa (orden serial, cargo text, area text, jefatura boolean) ON COMMIT DROP;
INSERT INTO mapa (cargo, area, jefatura) VALUES
 ('Gerente General',                                  'Gerencia General',          true),
 ('Líder de Transformación Organizacional',           'Gerencia General',          false),
 ('Líder de Innovación y Desarrollo',                 'Gerencia General',          false),
 ('Jefe de Administración y Finanzas',                'Administracion y Finanzas', true),
 ('Jefe de Tesorería y Cajas',                        'Administracion y Finanzas', false),
 ('Cajero',                                           'Administracion y Finanzas', false),
 ('Contador Interno',                                 'Administracion y Finanzas', false),
 ('Auxiliar Contable y Gestor de Activos y Archivo',  'Administracion y Finanzas', false),
 ('Jefe de RRHH',                                     'Recursos Humanos',          true),
 ('Jefe de Operaciones',                              'Operaciones',               true),
 ('Gestor de Compras e Importaciones',                'Operaciones',               false),
 ('Responsable de Gestión y Control Operativo',       'Operaciones',               false),
 ('Encargado de Producción',                          'Operaciones',               false),
 ('Encargado de Almacén',                             'Operaciones',               false),
 ('Operador de Almacén',                              'Operaciones',               false),
 ('Encargado Operativo de Sucursal',                  'Operaciones',               false),
 ('Jefe Comercial',                                   'Comercial',                 true),
 ('Jefe Nacional de Ventas',                          'Comercial',                 false),
 ('Asesor Comercial Mostrador',                       'Comercial',                 false),
 ('Asesor Comercial Digital',                         'Comercial',                 false),
 ('Asesor Comercial Especializado',                   'Comercial',                 false),
 ('Jefe de Marketing',                                'Comercial',                 false),
 ('Diseñador Creativo Multimedia',                    'Comercial',                 false),
 ('Jefe de Servicio Técnico',                         'Soporte Tecnico',           true),
 ('Coordinador de Soporte Técnico',                   'Soporte Tecnico',           false),
 ('Técnico Especialista',                             'Soporte Tecnico',           false),
 ('Responsable de TI y Sistemas',                     'Tecnologia y Sistemas',     true);

UPDATE ajuste SET valor = (
  SELECT jsonb_build_object('lista', jsonb_agg(
    jsonb_build_object('nombre', m.cargo, 'areaId', a.id, 'jefatura', m.jefatura AND a.id IS NOT NULL)
    ORDER BY m.orden))
  FROM mapa m LEFT JOIN area a ON a.empresa_id = 1 AND a.nombre = m.area)
WHERE empresa_id = 1 AND clave = 'cargos';

-- 4. Quien esta sin area pero tiene un cargo del catalogo, va al area de su cargo.
UPDATE empleado e SET area_id = a.id
FROM empleado_ficha f
JOIN mapa m ON lower(m.cargo) = lower(f.cargo)
JOIN area a ON a.empresa_id = 1 AND a.nombre = m.area
WHERE f.empleado_id = e.id AND e.area_id IS NULL AND e.activo;

COMMIT;

-- Como quedo
WITH RECURSIVE t AS (
  SELECT id, nombre, padre_id, 0 AS nivel FROM area WHERE padre_id IS NULL AND empresa_id = 1
  UNION ALL
  SELECT a.id, a.nombre, a.padre_id, t.nivel + 1 FROM area a JOIN t ON a.padre_id = t.id)
SELECT repeat('  ', nivel) || nombre AS area,
       (SELECT count(*) FROM empleado e WHERE e.area_id = t.id AND e.activo) AS personas
FROM t ORDER BY nivel, nombre;
