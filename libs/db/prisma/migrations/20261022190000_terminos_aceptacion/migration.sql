-- CreateTable
CREATE TABLE "terminos_aceptacion" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "version" TEXT NOT NULL,
    "cliente" "ClienteSesion" NOT NULL DEFAULT 'web',
    "aceptado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip" TEXT,

    CONSTRAINT "terminos_aceptacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "terminos_aceptacion_usuario_id_version_key" ON "terminos_aceptacion"("usuario_id", "version");

-- CreateIndex
CREATE INDEX "terminos_aceptacion_empresa_id_aceptado_idx" ON "terminos_aceptacion"("empresa_id", "aceptado");

-- AddForeignKey
ALTER TABLE "terminos_aceptacion" ADD CONSTRAINT "terminos_aceptacion_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "terminos_aceptacion" ADD CONSTRAINT "terminos_aceptacion_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;
