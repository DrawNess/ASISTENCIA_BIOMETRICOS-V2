-- ADR-088: el nombre que se muestra es el formal de la ficha (nombres y apellidos); el del
-- biometrico queda aparte para reconocer a la persona en el equipo.

-- AlterTable
ALTER TABLE "empleado" ADD COLUMN "nombre_biometrico" TEXT;

-- Lo que hoy esta en nombre viene del equipo: se guarda aparte.
UPDATE "empleado" SET "nombre_biometrico" = "nombre" WHERE "nombre_biometrico" IS NULL;

-- El nombre formal para quien tiene nombres y apellido en la ficha.
UPDATE "empleado" e
SET "nombre" = trim(regexp_replace(concat_ws(' ', f."nombres", f."apellido_paterno", f."apellido_materno"), '\s+', ' ', 'g'))
FROM "empleado_ficha" f
WHERE f."empleado_id" = e."id"
  AND coalesce(trim(f."nombres"), '') <> ''
  AND coalesce(trim(f."apellido_paterno"), '') <> '';

-- La cuenta de esa persona se llama igual (el saludo, los autores, las listas de cuentas).
UPDATE "usuario" u
SET "nombre_completo" = e."nombre"
FROM "empleado" e
JOIN "empleado_ficha" f ON f."empleado_id" = e."id"
WHERE u."empleado_id" = e."id"
  AND coalesce(trim(f."nombres"), '') <> ''
  AND coalesce(trim(f."apellido_paterno"), '') <> '';
