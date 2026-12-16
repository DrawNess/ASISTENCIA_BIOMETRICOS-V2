-- Amigo invisible (2026-12-16): quien regala o recibe puede no estar en la app; queda su nombre.
ALTER TABLE "amigo_invisible_pareja" ALTER COLUMN "da_empleado_id" DROP NOT NULL,
ALTER COLUMN "recibe_empleado_id" DROP NOT NULL,
ADD COLUMN "da_nombre" TEXT,
ADD COLUMN "recibe_nombre" TEXT;
