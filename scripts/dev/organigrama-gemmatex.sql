-- Reorganiza las areas de DESARROLLO segun el organigrama oficial 2026-2027
-- (GES-DOC-001 v12) y carga el catalogo de cargos. Las sucursales dejan de
-- ser areas: cada persona queda en un area funcional y conserva su sucursal.
-- Idempotente: se puede correr mas de una vez.
--
--   docker compose -f docker/compose.yml exec -T db psql -U asistencia -d asistencia < scripts/dev/organigrama-gemmatex.sql

BEGIN;

-- 1. Areas de primer nivel (se renombran las que ya existen para no perder ids ni jefes)
UPDATE area SET nombre = 'Comercial'   WHERE nombre = 'COMERCIAL';
UPDATE area SET nombre = 'Operaciones' WHERE nombre = 'OPERACIONES';
INSERT INTO area (empresa_id, nombre, color)
SELECT e.id, n.nombre, n.color
FROM empresa e
CROSS JOIN (VALUES
  ('Administracion y Finanzas', '#8b7fd4'),
  ('Servicio Tecnico',          '#f28c38'),
  ('Tecnologia y Sistemas',     '#e05d5d')
) AS n(nombre, color)
WHERE NOT EXISTS (SELECT 1 FROM area a WHERE a.empresa_id = e.id AND a.nombre = n.nombre);

-- 2. Areas hijas: renombrar las existentes y crear las que faltan
UPDATE area SET nombre = 'Contabilidad'    WHERE nombre = 'CONTABILIDAD';
UPDATE area SET nombre = 'Almacen'         WHERE nombre = 'ALMACEN PRINCIPAL';
UPDATE area SET nombre = 'Tienda'          WHERE nombre = 'TIENDA';
UPDATE area SET nombre = 'Marketing'       WHERE nombre = 'MARKETING';
UPDATE area SET nombre = 'Soporte Tecnico' WHERE nombre = 'SOPORTE';
INSERT INTO area (empresa_id, nombre, color)
SELECT e.id, n.nombre, n.color
FROM empresa e
CROSS JOIN (VALUES
  ('Tesoreria y Cajas', '#8b7fd4'),
  ('Recursos Humanos',  '#8b7fd4'),
  ('Ventas',            '#6abf69')
) AS n(nombre, color)
WHERE NOT EXISTS (SELECT 1 FROM area a WHERE a.empresa_id = e.id AND a.nombre = n.nombre);

-- 3. Jerarquia (ADR-023)
UPDATE area h SET padre_id = p.id
FROM area p
WHERE p.empresa_id = h.empresa_id AND (
  (p.nombre = 'Administracion y Finanzas' AND h.nombre IN ('Contabilidad', 'Tesoreria y Cajas', 'Recursos Humanos')) OR
  (p.nombre = 'Operaciones'               AND h.nombre IN ('Almacen')) OR
  (p.nombre = 'Comercial'                 AND h.nombre IN ('Ventas', 'Tienda', 'Marketing')) OR
  (p.nombre = 'Servicio Tecnico'          AND h.nombre IN ('Soporte Tecnico'))
);

-- 4. Mover a la gente: las "areas" que eran sucursales pasan a Ventas;
--    "Administracion" (una persona) pasa al area madre.
UPDATE empleado e SET area_id = v.id
FROM area viejo, area v
WHERE e.area_id = viejo.id AND v.empresa_id = viejo.empresa_id AND v.nombre = 'Ventas'
  AND viejo.nombre IN ('Comercial', 'COMERCIAL-CEIBO', 'COMERCIAL-SATELITE', 'SANTA-CRUZ', 'COCHABAMBA');
UPDATE empleado e SET area_id = v.id
FROM area viejo, area v
WHERE e.area_id = viejo.id AND v.empresa_id = viejo.empresa_id
  AND v.nombre = 'Administracion y Finanzas' AND viejo.nombre = 'Administracion';

-- 5. Lo que colgaba de las areas que se van (tareas, eventos, anuncios) pasa a Ventas
UPDATE tarea t SET area_id = v.id FROM area viejo, area v
WHERE t.area_id = viejo.id AND v.empresa_id = viejo.empresa_id AND v.nombre = 'Ventas'
  AND viejo.nombre IN ('COMERCIAL-CEIBO', 'COMERCIAL-SATELITE', 'SANTA-CRUZ', 'COCHABAMBA', 'Administracion');
UPDATE evento t SET area_id = v.id FROM area viejo, area v
WHERE t.area_id = viejo.id AND v.empresa_id = viejo.empresa_id AND v.nombre = 'Ventas'
  AND viejo.nombre IN ('COMERCIAL-CEIBO', 'COMERCIAL-SATELITE', 'SANTA-CRUZ', 'COCHABAMBA', 'Administracion');
UPDATE anuncio t SET area_id = v.id FROM area viejo, area v
WHERE t.area_id = viejo.id AND v.empresa_id = viejo.empresa_id AND v.nombre = 'Ventas'
  AND viejo.nombre IN ('COMERCIAL-CEIBO', 'COMERCIAL-SATELITE', 'SANTA-CRUZ', 'COCHABAMBA', 'Administracion');

-- 6. Borrar las areas que eran sucursales (ya vacias) y las que Gemmatex no tiene
DELETE FROM area a WHERE a.nombre = 'Produccion' AND NOT EXISTS (SELECT 1 FROM empleado e WHERE e.area_id = a.id);
DELETE FROM area_jefe WHERE area_id IN (
  SELECT id FROM area WHERE nombre IN ('COMERCIAL-CEIBO', 'COMERCIAL-SATELITE', 'SANTA-CRUZ', 'COCHABAMBA', 'Administracion'));
DELETE FROM area WHERE nombre IN ('COMERCIAL-CEIBO', 'COMERCIAL-SATELITE', 'SANTA-CRUZ', 'COCHABAMBA', 'Administracion')
  AND NOT EXISTS (SELECT 1 FROM empleado e WHERE e.area_id = area.id);

-- 7. Catalogo de cargos, tal cual el organigrama
INSERT INTO ajuste (empresa_id, clave, valor)
SELECT id, 'cargos', jsonb_build_object('lista', jsonb_build_array(
  'Gerente General',
  'Jefe de Administración y Finanzas',
  'Jefe de RRHH',
  'Jefe de Tesorería y Cajas',
  'Cajero',
  'Contador Interno',
  'Auxiliar Contable y Gestor de Activos y Archivo',
  'Jefe de Operaciones',
  'Gestor de Compras e Importaciones',
  'Responsable de Gestión y Control Operativo',
  'Encargado de Producción',
  'Encargado de Almacén',
  'Operador de Almacén',
  'Encargado Operativo de Sucursal',
  'Jefe Comercial',
  'Jefe Nacional de Ventas',
  'Asesor Comercial Mostrador',
  'Asesor Comercial Digital',
  'Asesor Comercial Especializado',
  'Jefe de Marketing',
  'Diseñador Creativo Multimedia',
  'Jefe de Servicio Técnico',
  'Coordinador de Soporte Técnico',
  'Técnico Especialista',
  'Responsable de TI y Sistemas',
  'Líder de Transformación Organizacional',
  'Líder de Innovación y Desarrollo'
)) FROM empresa
ON CONFLICT (empresa_id, clave) DO UPDATE SET valor = EXCLUDED.valor;

-- 8. Cargos de la gente de desarrollo, coherentes con su area nueva
--    (los del seed anterior eran inventados; en produccion los carga RRHH)
WITH nuevo AS (
  SELECT e.id AS empleado_id,
    CASE a.nombre
      WHEN 'Ventas'          THEN (ARRAY['Asesor Comercial Mostrador','Asesor Comercial Digital','Asesor Comercial Especializado'])[1 + e.id % 3]
      WHEN 'Tienda'          THEN 'Asesor Comercial Mostrador'
      WHEN 'Marketing'       THEN 'Diseñador Creativo Multimedia'
      WHEN 'Contabilidad'    THEN CASE WHEN e.id % 4 = 0 THEN 'Contador Interno' ELSE 'Auxiliar Contable y Gestor de Activos y Archivo' END
      WHEN 'Almacen'         THEN CASE WHEN e.id % 5 = 0 THEN 'Encargado de Almacén' ELSE 'Operador de Almacén' END
      WHEN 'Soporte Tecnico' THEN 'Técnico Especialista'
      WHEN 'Operaciones'     THEN CASE WHEN e.id % 2 = 0 THEN 'Responsable de Gestión y Control Operativo' ELSE 'Gestor de Compras e Importaciones' END
      WHEN 'Administracion y Finanzas' THEN 'Jefe de Administración y Finanzas'
      ELSE NULL END AS cargo
  FROM empleado e
  JOIN area a ON a.id = e.area_id
  WHERE e.activo
)
UPDATE empleado_ficha f SET cargo = n.cargo
FROM nuevo n
WHERE f.empleado_id = n.empleado_id AND n.cargo IS NOT NULL;

-- 9. El jefe de Comercial (usuario de prueba) con su cargo del organigrama
UPDATE empleado_ficha f SET cargo = 'Jefe Comercial'
FROM empleado e JOIN usuario u ON u.empleado_id = e.id
WHERE f.empleado_id = e.id AND u.email = 'jefe.comercial@gemmatex.test';
-- ... y en el area Comercial (dirige a Ventas, Tienda y Marketing desde ahi)
UPDATE empleado e SET area_id = a.id
FROM usuario u, area a
WHERE u.empleado_id = e.id AND u.email = 'jefe.comercial@gemmatex.test'
  AND a.empresa_id = e.empresa_id AND a.nombre = 'Comercial';

-- 10. Gerencia General arriba de todo, con el gerente como jefe (ADR-023)
-- Gerente General como usuario de prueba (misma clave que los demas de dev)
INSERT INTO usuario (empresa_id, email, password_hash, rol, nombre_completo, activo, can_edit_marks)
SELECT e.id, 'gerente@gemmatex.test', u.password_hash, 'jefe_area', 'Gerente General', true, false
FROM empresa e, usuario u
WHERE u.email = 'rrhh@gemmatex.com.bo'
  AND NOT EXISTS (SELECT 1 FROM usuario x WHERE x.email = 'gerente@gemmatex.test');
-- El area raiz del organigrama
INSERT INTO area (empresa_id, nombre, color)
SELECT id, 'Gerencia General', '#00123c' FROM empresa
WHERE NOT EXISTS (SELECT 1 FROM area a WHERE a.empresa_id = empresa.id AND a.nombre = 'Gerencia General');
-- Las areas de primer nivel cuelgan de Gerencia
UPDATE area h SET padre_id = g.id
FROM area g
WHERE g.nombre = 'Gerencia General' AND g.empresa_id = h.empresa_id AND h.id <> g.id AND h.padre_id IS NULL
  AND h.nombre IN ('Administracion y Finanzas', 'Operaciones', 'Comercial', 'Servicio Tecnico', 'Tecnologia y Sistemas');
-- El gerente aprueba desde ahi
INSERT INTO area_jefe (area_id, usuario_id, es_suplente)
SELECT a.id, u.id, false FROM area a, usuario u
WHERE a.nombre = 'Gerencia General' AND u.email = 'gerente@gemmatex.test'
ON CONFLICT DO NOTHING;
-- Areas de prueba vacias que no existen en Gemmatex
DELETE FROM area a WHERE a.nombre IN ('Administracion', 'Produccion')
  AND NOT EXISTS (SELECT 1 FROM empleado e WHERE e.area_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM area h WHERE h.padre_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM tarea t WHERE t.area_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM evento t WHERE t.area_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM anuncio t WHERE t.area_id = a.id);

-- 11. Jhammil es de Sistemas: su registro y su cargo van con el area que dirige
UPDATE empleado e SET area_id = a.id
FROM usuario u, area a
WHERE u.empleado_id = e.id AND u.email = 'jhammilcalle@gemmatex.com'
  AND a.empresa_id = e.empresa_id AND a.nombre = 'Tecnologia y Sistemas';
UPDATE empleado_ficha f SET cargo = 'Responsable de TI y Sistemas'
FROM empleado e JOIN usuario u ON u.empleado_id = e.id
WHERE f.empleado_id = e.id AND u.email = 'jhammilcalle@gemmatex.com';

COMMIT;

SELECT COALESCE(p.nombre, '') AS depende_de, a.nombre AS area, count(e.id) FILTER (WHERE e.activo) AS personas,
       string_agg(DISTINCT COALESCE(u.nombre_completo, u.email), ', ') AS jefes_propios
FROM area a
LEFT JOIN area p ON p.id = a.padre_id
LEFT JOIN empleado e ON e.area_id = a.id
LEFT JOIN area_jefe aj ON aj.area_id = a.id
LEFT JOIN usuario u ON u.id = aj.usuario_id
GROUP BY p.nombre, a.nombre ORDER BY 1, 2;
