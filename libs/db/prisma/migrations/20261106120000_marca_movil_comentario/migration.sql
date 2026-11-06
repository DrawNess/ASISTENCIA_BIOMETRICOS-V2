-- El comentario de quien marca afuera: dónde está o qué está haciendo (ADR-105).
-- Sin tocar datos: las marcas anteriores quedan sin comentario.
ALTER TABLE "marca_movil" ADD COLUMN "comentario" TEXT;
