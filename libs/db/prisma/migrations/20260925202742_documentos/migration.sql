-- CreateEnum
CREATE TYPE "CategoriaDocumento" AS ENUM ('manual', 'politica', 'formulario', 'otro');

-- CreateTable
CREATE TABLE "documento" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "titulo" TEXT NOT NULL,
    "descripcion" TEXT,
    "categoria" "CategoriaDocumento" NOT NULL DEFAULT 'otro',
    "nombre_archivo" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "tamano" INTEGER NOT NULL,
    "datos" BYTEA NOT NULL,
    "para_roles" "RolUsuario"[] DEFAULT ARRAY[]::"RolUsuario"[],
    "para_cargos" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "para_areas" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "orden" INTEGER NOT NULL DEFAULT 0,
    "archivado" BOOLEAN NOT NULL DEFAULT false,
    "creado_por_id" INTEGER NOT NULL,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "documento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "documento_empresa_id_archivado_idx" ON "documento"("empresa_id", "archivado");

-- AddForeignKey
ALTER TABLE "documento" ADD CONSTRAINT "documento_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documento" ADD CONSTRAINT "documento_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
