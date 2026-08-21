-- CreateTable
CREATE TABLE "anuncio" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "titulo" TEXT NOT NULL,
    "cuerpo" TEXT NOT NULL,
    "autor_id" INTEGER NOT NULL,
    "area_id" INTEGER,
    "fijado" BOOLEAN NOT NULL DEFAULT false,
    "archivado" BOOLEAN NOT NULL DEFAULT false,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "anuncio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anuncio_visto" (
    "anuncio_id" INTEGER NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "visto" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anuncio_visto_pkey" PRIMARY KEY ("anuncio_id","usuario_id")
);

-- CreateIndex
CREATE INDEX "anuncio_empresa_id_archivado_fijado_idx" ON "anuncio"("empresa_id", "archivado", "fijado");

-- AddForeignKey
ALTER TABLE "anuncio" ADD CONSTRAINT "anuncio_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anuncio" ADD CONSTRAINT "anuncio_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anuncio" ADD CONSTRAINT "anuncio_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "area"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anuncio_visto" ADD CONSTRAINT "anuncio_visto_anuncio_id_fkey" FOREIGN KEY ("anuncio_id") REFERENCES "anuncio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anuncio_visto" ADD CONSTRAINT "anuncio_visto_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
