-- "Texto con fondo" (ADR-078): el fondo de la marca (o un color) y el color del texto.

-- AlterTable
ALTER TABLE "anuncio" ADD COLUMN "fondo" TEXT,
ADD COLUMN "color_texto" TEXT;
