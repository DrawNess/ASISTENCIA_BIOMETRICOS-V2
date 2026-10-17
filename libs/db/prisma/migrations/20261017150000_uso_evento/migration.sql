-- CreateTable
CREATE TABLE "uso_evento" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "cliente" "ClienteSesion" NOT NULL DEFAULT 'web',
    "version_app" TEXT,
    "tipo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "detalle" TEXT,
    "duracion_ms" INTEGER,
    "en" TIMESTAMPTZ(6) NOT NULL,
    "recibido" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "uso_evento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "uso_evento_empresa_id_en_idx" ON "uso_evento"("empresa_id", "en");

-- CreateIndex
CREATE INDEX "uso_evento_usuario_id_en_idx" ON "uso_evento"("usuario_id", "en");

-- AddForeignKey
ALTER TABLE "uso_evento" ADD CONSTRAINT "uso_evento_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uso_evento" ADD CONSTRAINT "uso_evento_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;
