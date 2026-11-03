-- La carta firmada de cada anticipo o prestamo, y la persona del ERP de una cuenta sin ficha (ADR-102).
-- AlterTable
ALTER TABLE "usuario" ADD COLUMN     "erp_empleado" TEXT;

-- CreateTable
CREATE TABLE "adelanto_carta" (
    "adelanto_id" INTEGER NOT NULL,
    "mime" TEXT NOT NULL,
    "nombre_archivo" TEXT NOT NULL,
    "tamano" INTEGER NOT NULL,
    "datos" BYTEA NOT NULL,
    "subido_por_id" INTEGER NOT NULL,
    "subido" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "adelanto_carta_pkey" PRIMARY KEY ("adelanto_id")
);

-- AddForeignKey
ALTER TABLE "adelanto_carta" ADD CONSTRAINT "adelanto_carta_adelanto_id_fkey" FOREIGN KEY ("adelanto_id") REFERENCES "adelanto"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adelanto_carta" ADD CONSTRAINT "adelanto_carta_subido_por_id_fkey" FOREIGN KEY ("subido_por_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
