-- Amigo invisible (2026-12-16): un anuncio que ve una sola persona y las parejas que carga RR.HH.
ALTER TABLE "anuncio" ADD COLUMN "para_usuario_id" INTEGER;
CREATE INDEX "anuncio_para_usuario_id_idx" ON "anuncio"("para_usuario_id");

CREATE TABLE "amigo_invisible" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "titulo" TEXT NOT NULL,
    "mensaje" TEXT NOT NULL,
    "creado_por_id" INTEGER,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "terminado" TIMESTAMPTZ(6),
    CONSTRAINT "amigo_invisible_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "amigo_invisible_empresa_id_idx" ON "amigo_invisible"("empresa_id");

CREATE TABLE "amigo_invisible_pareja" (
    "id" SERIAL NOT NULL,
    "amigo_invisible_id" INTEGER NOT NULL,
    "da_empleado_id" INTEGER NOT NULL,
    "recibe_empleado_id" INTEGER NOT NULL,
    "anuncio_id" INTEGER,
    CONSTRAINT "amigo_invisible_pareja_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "amigo_invisible_pareja_amigo_invisible_id_da_empleado_id_key" ON "amigo_invisible_pareja"("amigo_invisible_id", "da_empleado_id");
CREATE UNIQUE INDEX "amigo_invisible_pareja_amigo_invisible_id_recibe_empleado_i_key" ON "amigo_invisible_pareja"("amigo_invisible_id", "recibe_empleado_id");
ALTER TABLE "amigo_invisible_pareja" ADD CONSTRAINT "amigo_invisible_pareja_amigo_invisible_id_fkey" FOREIGN KEY ("amigo_invisible_id") REFERENCES "amigo_invisible"("id") ON DELETE CASCADE ON UPDATE CASCADE;
