-- Evento entre dos fechas (plan de Anuncios, fase 3): "hasta" opcional, el mismo dia si falta.
ALTER TABLE "anuncio" ADD COLUMN "evento_hasta" TIMESTAMPTZ(6);
