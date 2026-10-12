-- AlterTable
ALTER TABLE "adelanto" ADD COLUMN     "rrhh_respuesta" TEXT,
ADD COLUMN     "rrhh_respuesta_en" TIMESTAMPTZ(6),
ADD COLUMN     "rrhh_respuesta_por_id" INTEGER;

-- AddForeignKey
ALTER TABLE "adelanto" ADD CONSTRAINT "adelanto_rrhh_respuesta_por_id_fkey" FOREIGN KEY ("rrhh_respuesta_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

