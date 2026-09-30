-- CreateTable
CREATE TABLE "documento_empleado" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "empleado_id" INTEGER NOT NULL,
    "categoria" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "nota" TEXT,
    "mime" TEXT NOT NULL,
    "nombre_archivo" TEXT NOT NULL,
    "tamano" INTEGER NOT NULL,
    "datos" BYTEA NOT NULL,
    "fecha" DATE,
    "vence" DATE,
    "archivado" BOOLEAN NOT NULL DEFAULT false,
    "subido_por_id" INTEGER,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documento_empleado_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "documento_empleado_empleado_id_archivado_idx" ON "documento_empleado"("empleado_id", "archivado");

-- CreateIndex
CREATE INDEX "documento_empleado_empresa_id_vence_idx" ON "documento_empleado"("empresa_id", "vence");

-- AddForeignKey
ALTER TABLE "documento_empleado" ADD CONSTRAINT "documento_empleado_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

