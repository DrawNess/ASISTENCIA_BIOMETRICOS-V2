-- Organigrama de Gemmatex, igual que en desarrollo (2026-10-01): 6 áreas y 30
-- cargos con su jefatura, a quién reportan, nivel y relación. SIN personas:
-- no cambia el área ni el cargo de nadie, y no pone suplentes.
--
-- Uso, en el servidor, desde la raíz del repo:
--   set -a; . ./.env; set +a
--   psql "$DATABASE_URL" -f tools/organigrama/cargar-organigrama-gemmatex.sql
--
-- Primero muestra lo que hay y lo que va a cambiar, y pide escribir SI.
-- Todo va en una sola transacción. Se puede correr otra vez:
--   - las áreas que ya existen (mismo nombre) no se duplican;
--   - el catálogo de cargos se reemplaza por este. El que había antes de la
--     primera corrida queda en el ajuste 'cargos.antes-organigrama'.
-- Hacer un respaldo de la base antes (tools/backup/backup-db.sh).

\set ON_ERROR_STOP on
\pset footer off

-- Una sola empresa: si hay más, no se sabe a cuál cargarle el organigrama.
select count(*) = 1 as una_empresa from empresa \gset
\if :una_empresa
\else
  \echo 'ERROR: hay más de una empresa en la base. No se cambió nada.'
  \quit
\endif
select id as empresa, nombre as empresa_nombre from empresa \gset

create temp table org_area (nombre text primary key, color text, orden int) on commit preserve rows;
insert into org_area (nombre, color, orden) values
  ('Gobierno y Alta Direccion', '#111111', 1),
  ('Administracion y Finanzas', '#8e44ad', 2),
  ('Operaciones', '#2e86de', 3),
  ('Comercial', '#27ae60', 4),
  ('Servicio Tecnico', '#f39c12', 5),
  ('Tecnologia y Sistemas', '#e74c3c', 6);

create temp table org_cargo (
  orden int primary key, area text, nombre text, jefatura boolean,
  reporta_a text, nivel text, relacion text
) on commit preserve rows;
insert into org_cargo values
  (1, 'Gobierno y Alta Direccion', 'Accionistas', false, NULL, 'gobierno', 'jerarquica'),
  (2, 'Gobierno y Alta Direccion', 'Directorio', false, 'Accionistas', 'gobierno', 'jerarquica'),
  (3, 'Gobierno y Alta Direccion', 'Gerente General', true, 'Directorio', 'gobierno', 'jerarquica'),
  (4, 'Gobierno y Alta Direccion', 'Líder de Transformación Organizacional', false, 'Gerente General', 'estrategico', 'staff'),
  (5, 'Gobierno y Alta Direccion', 'Líder de Innovación y Desarrollo', false, 'Gerente General', 'estrategico', 'staff'),
  (6, 'Administracion y Finanzas', 'Jefe de Administración y Finanzas', true, 'Gerente General', 'estrategico', 'jerarquica'),
  (7, 'Administracion y Finanzas', 'Contador Externo', false, 'Jefe de Administración y Finanzas', 'estrategico', 'externa'),
  (8, 'Administracion y Finanzas', 'Jefe de RRHH', false, 'Jefe de Administración y Finanzas', 'tactico_gestion', 'jerarquica'),
  (9, 'Administracion y Finanzas', 'Jefe de Tesorería y Cajas', false, 'Jefe de Administración y Finanzas', 'tactico_coordinacion', 'jerarquica'),
  (10, 'Administracion y Finanzas', 'Contador Interno', false, 'Jefe de Administración y Finanzas', 'tactico_coordinacion', 'jerarquica'),
  (11, 'Administracion y Finanzas', 'Cajero', false, 'Jefe de Tesorería y Cajas', 'operativo_ejecucion', 'jerarquica'),
  (12, 'Administracion y Finanzas', 'Auxiliar Contable y Gestor de Activos y Archivo', false, 'Contador Interno', 'operativo_ejecucion', 'jerarquica'),
  (13, 'Operaciones', 'Jefe de Operaciones', true, 'Gerente General', 'estrategico', 'jerarquica'),
  (14, 'Operaciones', 'Gestor de Compras e Importaciones', false, 'Jefe de Operaciones', 'tactico_coordinacion', 'jerarquica'),
  (15, 'Operaciones', 'Responsable de Gestión y Control Operativo', false, 'Jefe de Operaciones', 'tactico_coordinacion', 'jerarquica'),
  (16, 'Operaciones', 'Encargado de Producción', false, 'Jefe de Operaciones', 'operativo_supervision', 'jerarquica'),
  (17, 'Operaciones', 'Encargado de Almacén', false, 'Jefe de Operaciones', 'operativo_supervision', 'jerarquica'),
  (18, 'Operaciones', 'Encargado Operativo de Sucursal', false, 'Jefe de Operaciones', 'operativo_supervision', 'jerarquica'),
  (19, 'Operaciones', 'Operador de Almacén', false, 'Encargado de Almacén', 'operativo_ejecucion', 'jerarquica'),
  (20, 'Comercial', 'Jefe Comercial', true, 'Gerente General', 'estrategico', 'jerarquica'),
  (21, 'Comercial', 'Jefe Nacional de Ventas', false, 'Jefe Comercial', 'tactico_coordinacion', 'jerarquica'),
  (22, 'Comercial', 'Jefe de Marketing', false, 'Jefe Comercial', 'tactico_coordinacion', 'jerarquica'),
  (23, 'Comercial', 'Asesor Comercial Mostrador', false, 'Jefe Nacional de Ventas', 'operativo_ejecucion', 'jerarquica'),
  (24, 'Comercial', 'Asesor Comercial Digital', false, 'Jefe Nacional de Ventas', 'operativo_ejecucion', 'jerarquica'),
  (25, 'Comercial', 'Asesor Comercial Especializado', false, 'Jefe Nacional de Ventas', 'operativo_ejecucion', 'jerarquica'),
  (26, 'Comercial', 'Diseñador Creativo Multimedia', false, 'Jefe de Marketing', 'operativo_ejecucion', 'jerarquica'),
  (27, 'Servicio Tecnico', 'Jefe de Servicio Técnico', true, 'Gerente General', 'tactico_gestion', 'jerarquica'),
  (28, 'Servicio Tecnico', 'Coordinador de Soporte Técnico', false, 'Jefe de Servicio Técnico', 'tactico_coordinacion', 'jerarquica'),
  (29, 'Servicio Tecnico', 'Técnico Especialista', false, 'Coordinador de Soporte Técnico', 'operativo_ejecucion', 'jerarquica'),
  (30, 'Tecnologia y Sistemas', 'Responsable de TI y Sistemas', true, 'Gerente General', 'tactico_gestion', 'jerarquica');

\echo
\echo '================================================================'
\echo ' Organigrama de Gemmatex para la empresa:' :empresa_nombre
\echo '================================================================'

\echo
\echo '1. Áreas del organigrama'
select o.nombre as area, o.color,
       case when a.id is null then 'se crea' else 'ya existe' end as que_pasa
from org_area o
left join area a on a.empresa_id = :empresa and a.nombre = o.nombre
order by o.orden;

\echo 'Otras áreas que ya hay en la base (no se tocan):'
select a.nombre as area,
       (select count(*) from empleado e where e.area_id = a.id and e.activo) as personas_activas
from area a
where a.empresa_id = :empresa and a.nombre not in (select nombre from org_area)
order by a.nombre;

\echo
\echo '2. Catálogo de cargos que hay hoy (se reemplaza por los 30 de arriba)'
select coalesce(jsonb_array_length(valor -> 'lista'), 0) as cargos_hoy
from ajuste where empresa_id = :empresa and clave = 'cargos';
\echo 'Cargos de hoy que no están en el nuevo catálogo:'
select coalesce(x ->> 'nombre', x #>> '{}') as cargo
from ajuste, jsonb_array_elements(coalesce(valor -> 'lista', '[]'::jsonb)) x
where empresa_id = :empresa and clave = 'cargos'
  and lower(trim(coalesce(x ->> 'nombre', x #>> '{}'))) not in (select lower(nombre) from org_cargo);

\echo
\echo '3. Personas cuya ficha ya tiene escrito un cargo del catálogo'
\echo '   No se les cambia nada, pero el organigrama las va a mostrar en ese cargo.'
select c.nombre as cargo, count(*) as personas, string_agg(e.nombre, ', ' order by e.nombre) as quienes
from org_cargo c
join empleado_ficha f on lower(trim(f.cargo)) = lower(c.nombre)
join empleado e on e.id = f.empleado_id and e.empresa_id = :empresa and e.activo
group by c.orden, c.nombre
order by c.orden;

\echo
\echo '4. Usuarios que hoy tienen el rol "Jefe de área"'
\echo '   La app recalcula ese rol con el organigrama cuando se guarda algo en'
\echo '   Configuración (Cargos, Organigrama o un empleado). Quien no tenga gente'
\echo '   a cargo en el organigrama pasa a "Trabajador".'
select coalesce(nullif(trim(u.nombre_completo), ''), u.email) as usuario, u.email
from usuario u
where u.empresa_id = :empresa and u.activo and u.rol = 'jefe_area'
order by 1;

\echo
\prompt 'Escribí SI para crear las áreas y cargar los cargos (otra cosa cancela): ' confirma
select upper(trim(:'confirma')) = 'SI' as seguir \gset
\if :seguir
begin;

insert into area (empresa_id, nombre, color)
select :empresa, nombre, color from org_area order by orden
on conflict (empresa_id, nombre) do nothing;

-- El catálogo de antes de la primera corrida, por si hay que volver atrás.
insert into ajuste (empresa_id, clave, valor)
select empresa_id, 'cargos.antes-organigrama', valor
from ajuste where empresa_id = :empresa and clave = 'cargos'
  and not exists (select 1 from auditoria where empresa_id = :empresa and accion = 'organigrama.cargar')
on conflict (empresa_id, clave) do nothing;

insert into ajuste (empresa_id, clave, valor)
select :empresa, 'cargos', jsonb_build_object('lista', jsonb_agg(
         jsonb_build_object(
           'nombre', c.nombre, 'areaId', a.id, 'jefatura', c.jefatura,
           'reportaA', c.reporta_a, 'nivel', c.nivel, 'relacion', c.relacion,
           'suplentes', '[]'::jsonb)
         order by c.orden))
from org_cargo c
join area a on a.empresa_id = :empresa and a.nombre = c.area
on conflict (empresa_id, clave) do update set valor = excluded.valor;

insert into auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, despues)
values (:empresa, null, 'organigrama.cargar', 'ajuste', 'cargos',
        jsonb_build_object('origen', 'tools/organigrama/cargar-organigrama-gemmatex.sql',
                           'areas', (select count(*) from org_area),
                           'cargos', (select count(*) from org_cargo),
                           'personas', 'sin cambios'));

commit;

\echo
\echo 'Listo. Así quedó:'
select a.nombre as area,
       (select count(*) from ajuste j, jsonb_array_elements(j.valor -> 'lista') x
        where j.empresa_id = :empresa and j.clave = 'cargos' and (x ->> 'areaId')::int = a.id) as cargos
from area a
join org_area o on o.nombre = a.nombre
where a.empresa_id = :empresa
order by o.orden;
\echo 'En la app: Configuración → Áreas, Cargos y Organigrama.'
\else
\echo 'Cancelado: no se cambió nada.'
\endif
