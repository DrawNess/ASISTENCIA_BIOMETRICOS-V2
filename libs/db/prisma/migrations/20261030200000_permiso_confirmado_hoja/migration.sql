-- RR.HH. confirma lo que aprobo el jefe y el solicitante envia la hoja firmada (ADR-100).
-- AlterTable
ALTER TABLE "permiso" ADD COLUMN     "confirmado_en" TIMESTAMPTZ(6),
ADD COLUMN     "confirmado_por_id" INTEGER;

-- CreateTable
CREATE TABLE "permiso_hoja" (
    "permiso_id" INTEGER NOT NULL,
    "mime" TEXT NOT NULL,
    "nombre_archivo" TEXT NOT NULL,
    "tamano" INTEGER NOT NULL,
    "datos" BYTEA NOT NULL,
    "subido_por_id" INTEGER NOT NULL,
    "subido" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permiso_hoja_pkey" PRIMARY KEY ("permiso_id")
);

-- AddForeignKey
ALTER TABLE "permiso" ADD CONSTRAINT "permiso_confirmado_por_id_fkey" FOREIGN KEY ("confirmado_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permiso_hoja" ADD CONSTRAINT "permiso_hoja_permiso_id_fkey" FOREIGN KEY ("permiso_id") REFERENCES "permiso"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permiso_hoja" ADD CONSTRAINT "permiso_hoja_subido_por_id_fkey" FOREIGN KEY ("subido_por_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

