-- Prestamos en cuotas (ADR-062): 1 = adelanto, 2 o mas = cuotas mensuales
ALTER TABLE "adelanto" ADD COLUMN "cuotas" INTEGER NOT NULL DEFAULT 1;
