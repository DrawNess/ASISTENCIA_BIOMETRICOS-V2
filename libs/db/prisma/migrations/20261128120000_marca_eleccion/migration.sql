-- Lo que RR.HH. eligio que sea una marca: la salida o la entrada (ADR-132, 2026-11-28).
CREATE TABLE "marca_eleccion" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "marcacion_id" INTEGER NOT NULL,
    "rol" TEXT NOT NULL,
    "por_id" INTEGER NOT NULL,
    "en" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marca_eleccion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "marca_eleccion_marcacion_id_key" ON "marca_eleccion"("marcacion_id");

ALTER TABLE "marca_eleccion" ADD CONSTRAINT "marca_eleccion_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "marca_eleccion" ADD CONSTRAINT "marca_eleccion_marcacion_id_fkey" FOREIGN KEY ("marcacion_id") REFERENCES "marcacion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "marca_eleccion" ADD CONSTRAINT "marca_eleccion_por_id_fkey" FOREIGN KEY ("por_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
