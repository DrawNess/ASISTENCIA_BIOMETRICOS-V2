-- AlterEnum
ALTER TYPE "TipoEvento" ADD VALUE 'cita';

-- AlterTable
ALTER TABLE "evento" ADD COLUMN     "agenda_citas_id" INTEGER;

-- CreateTable
CREATE TABLE "agenda_citas" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "dueno_id" INTEGER NOT NULL,
    "titulo" TEXT NOT NULL,
    "descripcion" TEXT,
    "duracion_min" INTEGER NOT NULL DEFAULT 30,
    "disponibilidad" JSONB NOT NULL DEFAULT '[]',
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "agenda_citas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "agenda_citas_empresa_id_activa_idx" ON "agenda_citas"("empresa_id", "activa");

-- AddForeignKey
ALTER TABLE "evento" ADD CONSTRAINT "evento_agenda_citas_id_fkey" FOREIGN KEY ("agenda_citas_id") REFERENCES "agenda_citas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agenda_citas" ADD CONSTRAINT "agenda_citas_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agenda_citas" ADD CONSTRAINT "agenda_citas_dueno_id_fkey" FOREIGN KEY ("dueno_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
