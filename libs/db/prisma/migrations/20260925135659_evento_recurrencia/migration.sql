-- AlterTable
ALTER TABLE "evento" ADD COLUMN     "excepciones" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "recurrencia" TEXT;
