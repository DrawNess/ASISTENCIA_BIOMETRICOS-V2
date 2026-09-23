-- CreateTable
CREATE TABLE "permiso_mensaje" (
    "id" SERIAL NOT NULL,
    "permiso_id" INTEGER NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "cuerpo" TEXT NOT NULL,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permiso_mensaje_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "permiso_mensaje_permiso_id_creado_idx" ON "permiso_mensaje"("permiso_id", "creado");

-- AddForeignKey
ALTER TABLE "permiso_mensaje" ADD CONSTRAINT "permiso_mensaje_permiso_id_fkey" FOREIGN KEY ("permiso_id") REFERENCES "permiso"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permiso_mensaje" ADD CONSTRAINT "permiso_mensaje_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
