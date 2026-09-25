-- AlterTable
ALTER TABLE "evento" ADD COLUMN     "anuncio_id" INTEGER;

-- CreateIndex
CREATE INDEX "evento_anuncio_id_idx" ON "evento"("anuncio_id");

-- AddForeignKey
ALTER TABLE "evento" ADD CONSTRAINT "evento_anuncio_id_fkey" FOREIGN KEY ("anuncio_id") REFERENCES "anuncio"("id") ON DELETE SET NULL ON UPDATE CASCADE;
