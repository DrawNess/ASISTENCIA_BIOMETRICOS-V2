-- AlterTable
ALTER TABLE "anuncio" ADD COLUMN "lectura_obligatoria" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "encuesta_cierra" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "anuncio_opcion" (
    "id" SERIAL NOT NULL,
    "anuncio_id" INTEGER NOT NULL,
    "texto" TEXT NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "anuncio_opcion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anuncio_voto" (
    "anuncio_id" INTEGER NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "opcion_id" INTEGER NOT NULL,
    "cuando" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anuncio_voto_pkey" PRIMARY KEY ("anuncio_id","usuario_id")
);

-- CreateTable
CREATE TABLE "anuncio_lectura" (
    "anuncio_id" INTEGER NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "cuando" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anuncio_lectura_pkey" PRIMARY KEY ("anuncio_id","usuario_id")
);

-- CreateTable
CREATE TABLE "anuncio_guardado" (
    "anuncio_id" INTEGER NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "cuando" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anuncio_guardado_pkey" PRIMARY KEY ("anuncio_id","usuario_id")
);

-- CreateIndex
CREATE INDEX "anuncio_opcion_anuncio_id_idx" ON "anuncio_opcion"("anuncio_id");

-- CreateIndex
CREATE INDEX "anuncio_voto_opcion_id_idx" ON "anuncio_voto"("opcion_id");

-- CreateIndex
CREATE INDEX "anuncio_guardado_usuario_id_idx" ON "anuncio_guardado"("usuario_id");

-- AddForeignKey
ALTER TABLE "anuncio_opcion" ADD CONSTRAINT "anuncio_opcion_anuncio_id_fkey" FOREIGN KEY ("anuncio_id") REFERENCES "anuncio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anuncio_voto" ADD CONSTRAINT "anuncio_voto_anuncio_id_fkey" FOREIGN KEY ("anuncio_id") REFERENCES "anuncio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anuncio_voto" ADD CONSTRAINT "anuncio_voto_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anuncio_voto" ADD CONSTRAINT "anuncio_voto_opcion_id_fkey" FOREIGN KEY ("opcion_id") REFERENCES "anuncio_opcion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anuncio_lectura" ADD CONSTRAINT "anuncio_lectura_anuncio_id_fkey" FOREIGN KEY ("anuncio_id") REFERENCES "anuncio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anuncio_lectura" ADD CONSTRAINT "anuncio_lectura_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anuncio_guardado" ADD CONSTRAINT "anuncio_guardado_anuncio_id_fkey" FOREIGN KEY ("anuncio_id") REFERENCES "anuncio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anuncio_guardado" ADD CONSTRAINT "anuncio_guardado_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;
