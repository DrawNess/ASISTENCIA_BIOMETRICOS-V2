-- Organigrama de DESARROLLO igual al PDF oficial (GES-DOC-001 v12, 31/08/2026):
-- las areas del PDF debajo de "Gobierno y Alta Direccion", sin sub-areas, y el
-- catalogo de cargos con su cadena (a quien reporta), nivel organizacional y
-- tipo de relacion. Recursos Humanos NO es un area en el PDF: es el cargo
-- "Jefe de RRHH" dentro de Administracion y Finanzas. Idempotente.
--
--   docker compose -f docker/compose.yml exec -T db psql -U asistencia -d asistencia < scripts/dev/organigrama-gemmatex-v2.sql
--
-- Los jefes NO se nombran aca: se hacen por la API (quedan auditados).
BEGIN;

-- 1. Areas como en el PDF: nombres, colores de la leyenda y todas colgando de la raiz.
UPDATE area SET nombre = 'Gobierno y Alta Direccion' WHERE empresa_id = 1 AND nombre = 'Gerencia General';
UPDATE area SET nombre = 'Servicio Tecnico' WHERE empresa_id = 1 AND nombre = 'Soporte Tecnico';
INSERT INTO area (empresa_id, nombre, color)
SELECT 1, 'Gobierno y Alta Direccion', '#111111'
WHERE NOT EXISTS (SELECT 1 FROM area WHERE empresa_id = 1 AND nombre = 'Gobierno y Alta Direccion');
UPDATE area SET color = '#111111', padre_id = NULL WHERE empresa_id = 1 AND nombre = 'Gobierno y Alta Direccion';

CREATE TEMP TABLE areas_pdf (nombre text, color text) ON COMMIT DROP;
INSERT INTO areas_pdf VALUES
 ('Administracion y Finanzas', '#8e44ad'),
 ('Operaciones',               '#2e86de'),
 ('Comercial',                 '#27ae60'),
 ('Servicio Tecnico',          '#f39c12'),
 ('Tecnologia y Sistemas',     '#e74c3c');
INSERT INTO area (empresa_id, nombre, color, padre_id)
SELECT 1, p.nombre, p.color, (SELECT id FROM area WHERE empresa_id = 1 AND nombre = 'Gobierno y Alta Direccion')
FROM areas_pdf p
WHERE NOT EXISTS (SELECT 1 FROM area a WHERE a.empresa_id = 1 AND a.nombre = p.nombre);
UPDATE area a SET color = p.color,
  padre_id = (SELECT id FROM area WHERE empresa_id = 1 AND nombre = 'Gobierno y Alta Direccion')
FROM areas_pdf p WHERE a.empresa_id = 1 AND a.nombre = p.nombre;

-- 2. Lo que sobra se pliega: "Recursos Humanos" pasa a Administracion y Finanzas
--    (en el PDF es un cargo) y cualquier sub-area (nieta de la raiz) sube a su madre.
CREATE TEMP TABLE mover ON COMMIT DROP AS
  SELECT a.id, (SELECT id FROM area WHERE empresa_id = 1 AND nombre = 'Administracion y Finanzas') AS destino
  FROM area a WHERE a.empresa_id = 1 AND a.nombre = 'Recursos Humanos'
  UNION ALL
  SELECT a.id, a.padre_id FROM area a JOIN area p ON p.id = a.padre_id
  WHERE a.empresa_id = 1 AND p.padre_id IS NOT NULL AND a.nombre <> 'Recursos Humanos';
UPDATE empleado e SET area_id = m.destino FROM mover m WHERE e.area_id = m.id;
UPDATE tarea    t SET area_id = m.destino FROM mover m WHERE t.area_id = m.id;
UPDATE evento   v SET area_id = m.destino FROM mover m WHERE v.area_id = m.id;
UPDATE anuncio  n SET area_id = m.destino FROM mover m WHERE n.area_id = m.id;
UPDATE permiso  x SET aprobador_area_id = m.destino FROM mover m WHERE x.aprobador_area_id = m.id;
DELETE FROM area_jefe WHERE area_id IN (SELECT id FROM mover);
DELETE FROM area WHERE id IN (SELECT id FROM mover);

-- 3. Catalogo de cargos, caja por caja como el PDF: area (color), a quien reporta,
--    nivel (banda) y tipo de relacion (linea llena, staff punteado, asesoria externa).
CREATE TEMP TABLE mapa (orden serial, cargo text, area text, jefatura boolean, reporta_a text, nivel text, relacion text) ON COMMIT DROP;
INSERT INTO mapa (cargo, area, jefatura, reporta_a, nivel, relacion) VALUES
 ('Accionistas',                                      'Gobierno y Alta Direccion', false, NULL,                                'gobierno',              'jerarquica'),
 ('Directorio',                                       'Gobierno y Alta Direccion', false, 'Accionistas',                       'gobierno',              'jerarquica'),
 ('Gerente General',                                  'Gobierno y Alta Direccion', true,  'Directorio',                        'gobierno',              'jerarquica'),
 ('Líder de Transformación Organizacional',           'Gobierno y Alta Direccion', false, 'Gerente General',                   'estrategico',           'staff'),
 ('Líder de Innovación y Desarrollo',                 'Gobierno y Alta Direccion', false, 'Gerente General',                   'estrategico',           'staff'),
 ('Jefe de Administración y Finanzas',                'Administracion y Finanzas', true,  'Gerente General',                                'estrategico',           'jerarquica'),
 ('Contador Externo',                                 'Administracion y Finanzas', false, 'Jefe de Administración y Finanzas', 'estrategico',           'externa'),
 ('Jefe de RRHH',                                     'Administracion y Finanzas', false, 'Jefe de Administración y Finanzas', 'tactico_gestion',       'jerarquica'),
 ('Jefe de Tesorería y Cajas',                        'Administracion y Finanzas', false, 'Jefe de Administración y Finanzas', 'tactico_coordinacion',  'jerarquica'),
 ('Contador Interno',                                 'Administracion y Finanzas', false, 'Jefe de Administración y Finanzas', 'tactico_coordinacion',  'jerarquica'),
 ('Cajero',                                           'Administracion y Finanzas', false, 'Jefe de Tesorería y Cajas',         'operativo_ejecucion',   'jerarquica'),
 ('Auxiliar Contable y Gestor de Activos y Archivo',  'Administracion y Finanzas', false, 'Contador Interno',                  'operativo_ejecucion',   'jerarquica'),
 ('Jefe de Operaciones',                              'Operaciones',               true,  'Gerente General',                                'estrategico',           'jerarquica'),
 ('Gestor de Compras e Importaciones',                'Operaciones',               false, 'Jefe de Operaciones',               'tactico_coordinacion',  'jerarquica'),
 ('Responsable de Gestión y Control Operativo',       'Operaciones',               false, 'Jefe de Operaciones',               'tactico_coordinacion',  'jerarquica'),
 ('Encargado de Producción',                          'Operaciones',               false, 'Jefe de Operaciones',               'operativo_supervision', 'jerarquica'),
 ('Encargado de Almacén',                             'Operaciones',               false, 'Jefe de Operaciones',               'operativo_supervision', 'jerarquica'),
 ('Encargado Operativo de Sucursal',                  'Operaciones',               false, 'Jefe de Operaciones',               'operativo_supervision', 'jerarquica'),
 ('Operador de Almacén',                              'Operaciones',               false, 'Encargado de Almacén',              'operativo_ejecucion',   'jerarquica'),
 ('Jefe Comercial',                                   'Comercial',                 true,  'Gerente General',                                'estrategico',           'jerarquica'),
 ('Jefe Nacional de Ventas',                          'Comercial',                 false, 'Jefe Comercial',                    'tactico_coordinacion',  'jerarquica'),
 ('Jefe de Marketing',                                'Comercial',                 false, 'Jefe Comercial',                    'tactico_coordinacion',  'jerarquica'),
 ('Asesor Comercial Mostrador',                       'Comercial',                 false, 'Jefe Nacional de Ventas',           'operativo_ejecucion',   'jerarquica'),
 ('Asesor Comercial Digital',                         'Comercial',                 false, 'Jefe Nacional de Ventas',           'operativo_ejecucion',   'jerarquica'),
 ('Asesor Comercial Especializado',                   'Comercial',                 false, 'Jefe Nacional de Ventas',           'operativo_ejecucion',   'jerarquica'),
 ('Diseñador Creativo Multimedia',                    'Comercial',                 false, 'Jefe de Marketing',                 'operativo_ejecucion',   'jerarquica'),
 ('Jefe de Servicio Técnico',                         'Servicio Tecnico',          true,  'Gerente General',                                'tactico_gestion',       'jerarquica'),
 ('Coordinador de Soporte Técnico',                   'Servicio Tecnico',          false, 'Jefe de Servicio Técnico',          'tactico_coordinacion',  'jerarquica'),
 ('Técnico Especialista',                             'Servicio Tecnico',          false, 'Coordinador de Soporte Técnico',    'operativo_ejecucion',   'jerarquica'),
 ('Responsable de TI y Sistemas',                     'Tecnologia y Sistemas',     true,  'Gerente General',                                'tactico_gestion',       'jerarquica');

UPDATE ajuste SET valor = (
  SELECT jsonb_build_object('lista', jsonb_agg(
    jsonb_build_object('nombre', m.cargo, 'areaId', a.id, 'jefatura', m.jefatura AND a.id IS NOT NULL,
                       'reportaA', m.reporta_a, 'nivel', m.nivel, 'relacion', m.relacion)
    ORDER BY m.orden))
  FROM mapa m LEFT JOIN area a ON a.empresa_id = 1 AND a.nombre = m.area)
WHERE empresa_id = 1 AND clave = 'cargos';

-- 4. Registros de prueba para que la cadena por cargo se vea completa arriba:
--    el gerente y la jefa de RRHH de dev ocupan su cargo (en produccion vienen del biometrico).
INSERT INTO empleado (empresa_id, sucursal_id, pin, nombre, activo, area_id, actualizado)
SELECT 1, (SELECT min(id) FROM sucursal WHERE empresa_id = 1), 'GG', 'Gerente General', true,
       (SELECT id FROM area WHERE empresa_id = 1 AND nombre = 'Gobierno y Alta Direccion'), now()
WHERE NOT EXISTS (SELECT 1 FROM empleado WHERE empresa_id = 1 AND pin = 'GG');
INSERT INTO empleado (empresa_id, sucursal_id, pin, nombre, activo, area_id, actualizado)
SELECT 1, (SELECT min(id) FROM sucursal WHERE empresa_id = 1), 'RH', 'Monica Ruiz', true,
       (SELECT id FROM area WHERE empresa_id = 1 AND nombre = 'Administracion y Finanzas'), now()
WHERE NOT EXISTS (SELECT 1 FROM empleado WHERE empresa_id = 1 AND pin = 'RH');
INSERT INTO empleado_ficha (empleado_id, cargo, actualizado)
SELECT e.id, c.cargo, now() FROM (VALUES ('GG', 'Gerente General'), ('RH', 'Jefe de RRHH')) AS c(pin, cargo)
JOIN empleado e ON e.empresa_id = 1 AND e.pin = c.pin
ON CONFLICT (empleado_id) DO UPDATE SET cargo = EXCLUDED.cargo;
UPDATE usuario SET empleado_id = (SELECT id FROM empleado WHERE empresa_id = 1 AND pin = 'GG')
 WHERE email = 'gerente@gemmatex.test' AND empleado_id IS NULL;
UPDATE usuario SET empleado_id = (SELECT id FROM empleado WHERE empresa_id = 1 AND pin = 'RH')
 WHERE email = 'rrhh@gemmatex.com.bo' AND empleado_id IS NULL;

-- 5. Las areas son planas (solo color y agrupacion) y ya no hay jefes nombrados
--    por area: la cadena la dan los cargos y sus suplentes.
UPDATE area SET padre_id = NULL WHERE empresa_id = 1;
DELETE FROM area_jefe WHERE area_id IN (SELECT id FROM area WHERE empresa_id = 1);

-- 6. Quien esta sin area pero tiene un cargo del catalogo, va al area de su cargo.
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
