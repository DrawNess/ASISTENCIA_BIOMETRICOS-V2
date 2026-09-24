-- AlterTable
ALTER TABLE "area" ADD COLUMN     "padre_id" INTEGER;

-- AddForeignKey
ALTER TABLE "area" ADD CONSTRAINT "area_padre_id_fkey" FOREIGN KEY ("padre_id") REFERENCES "area"("id") ON DELETE SET NULL ON UPDATE CASCADE;
