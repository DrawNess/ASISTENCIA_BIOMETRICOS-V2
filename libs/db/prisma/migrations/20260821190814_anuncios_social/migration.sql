-- CreateTable
CREATE TABLE "anuncio_foto" (
    "id" SERIAL NOT NULL,
    "anuncio_id" INTEGER NOT NULL,
    "mime" TEXT NOT NULL,
    "datos" BYTEA NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "anuncio_foto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anuncio_me_gusta" (
    "anuncio_id" INTEGER NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anuncio_me_gusta_pkey" PRIMARY KEY ("anuncio_id","usuario_id")
);

-- CreateTable
CREATE TABLE "anuncio_comentario" (
    "id" SERIAL NOT NULL,
    "anuncio_id" INTEGER NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "cuerpo" TEXT NOT NULL,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anuncio_comentario_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "anuncio_foto_anuncio_id_idx" ON "anuncio_foto"("anuncio_id");

-- CreateIndex
CREATE INDEX "anuncio_comentario_anuncio_id_idx" ON "anuncio_comentario"("anuncio_id");

-- AddForeignKey
ALTER TABLE "anuncio_foto" ADD CONSTRAINT "anuncio_foto_anuncio_id_fkey" FOREIGN KEY ("anuncio_id") REFERENCES "anuncio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anuncio_me_gusta" ADD CONSTRAINT "anuncio_me_gusta_anuncio_id_fkey" FOREIGN KEY ("anuncio_id") REFERENCES "anuncio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anuncio_me_gusta" ADD CONSTRAINT "anuncio_me_gusta_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anuncio_comentario" ADD CONSTRAINT "anuncio_comentario_anuncio_id_fkey" FOREIGN KEY ("anuncio_id") REFERENCES "anuncio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "anuncio_comentario" ADD CONSTRAINT "anuncio_comentario_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
