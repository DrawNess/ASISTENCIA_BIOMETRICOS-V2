-- AlterTable
ALTER TABLE "permiso" ADD COLUMN     "colectiva_id" INTEGER,
ADD COLUMN     "documento" TEXT,
ADD COLUMN     "documento_detalle" TEXT;

-- AlterTable
ALTER TABLE "vacacion_ajuste" ADD COLUMN     "documento" TEXT;

-- CreateTable
CREATE TABLE "vacacion_colectiva" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "fecha_desde" DATE NOT NULL,
    "fecha_hasta" DATE NOT NULL,
    "medio_dia" BOOLEAN NOT NULL DEFAULT false,
    "motivo" TEXT NOT NULL,
    "comunicado" TEXT NOT NULL,
    "sucursal_ids" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "creado_por_id" INTEGER NOT NULL,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anulada" TIMESTAMPTZ(6),
    "anulada_por_id" INTEGER,

    CONSTRAINT "vacacion_colectiva_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vacacion_colectiva_empresa_id_fecha_desde_idx" ON "vacacion_colectiva"("empresa_id", "fecha_desde");

-- AddForeignKey
ALTER TABLE "permiso" ADD CONSTRAINT "permiso_colectiva_id_fkey" FOREIGN KEY ("colectiva_id") REFERENCES "vacacion_colectiva"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vacacion_colectiva" ADD CONSTRAINT "vacacion_colectiva_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

