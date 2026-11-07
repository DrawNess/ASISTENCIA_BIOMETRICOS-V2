-- Las marcas del celular fuera del horario (ADR-107): RR.HH. decide si cuentan como horas extra.
ALTER TABLE "hora_extra" ADD COLUMN "origen" TEXT NOT NULL DEFAULT 'pedido';
ALTER TABLE "hora_extra" ADD COLUMN "avisado_en" TIMESTAMPTZ(6);
