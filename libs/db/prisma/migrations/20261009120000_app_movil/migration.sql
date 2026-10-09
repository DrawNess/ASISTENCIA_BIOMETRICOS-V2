-- App movil (ADR-066): sesion de la app ligada a un celular, celulares registrados para marcar
-- y marcas fuera de la oficina con foto y ubicacion.

-- CreateEnum
CREATE TYPE "ClienteSesion" AS ENUM ('web', 'movil');

-- CreateEnum
CREATE TYPE "EstadoCelular" AS ENUM ('activo', 'inactivo', 'pendiente', 'rechazado', 'revocado');

-- CreateEnum
CREATE TYPE "EstadoMarcaMovil" AS ENUM ('por_revisar', 'aceptada', 'rechazada');

-- AlterTable
ALTER TABLE "sesion" ADD COLUMN     "celular_id" INTEGER,
ADD COLUMN     "cliente" "ClienteSesion" NOT NULL DEFAULT 'web',
ADD COLUMN     "ultimo_uso" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "celular" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "instalacion" TEXT NOT NULL,
    "secreto_hash" TEXT NOT NULL,
    "nombre" TEXT,
    "plataforma" TEXT,
    "version_app" TEXT,
    "estado" "EstadoCelular" NOT NULL,
    "motivo" TEXT,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resuelto_por_id" INTEGER,
    "resuelto_en" TIMESTAMPTZ(6),
    "ultimo_uso" TIMESTAMPTZ(6),

    CONSTRAINT "celular_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marca_movil" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "empleado_id" INTEGER NOT NULL,
    "marcacion_id" INTEGER,
    "celular_id" INTEGER,
    "hora" TIMESTAMPTZ(6) NOT NULL,
    "latitud" DOUBLE PRECISION NOT NULL,
    "longitud" DOUBLE PRECISION NOT NULL,
    "precision_m" DOUBLE PRECISION NOT NULL,
    "ubicacion_en" TIMESTAMPTZ(6) NOT NULL,
    "simulada" BOOLEAN NOT NULL DEFAULT false,
    "foto" BYTEA,
    "foto_mime" TEXT,
    "foto_borrada" TIMESTAMPTZ(6),
    "ip" TEXT,
    "user_agent" TEXT,
    "alertas" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "estado" "EstadoMarcaMovil" NOT NULL DEFAULT 'por_revisar',
    "revisado_por_id" INTEGER,
    "revisado_en" TIMESTAMPTZ(6),
    "motivo_rechazo" TEXT,

    CONSTRAINT "marca_movil_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "celular_empresa_id_estado_idx" ON "celular"("empresa_id", "estado");

-- CreateIndex
CREATE INDEX "celular_instalacion_idx" ON "celular"("instalacion");

-- CreateIndex
CREATE UNIQUE INDEX "celular_usuario_id_instalacion_key" ON "celular"("usuario_id", "instalacion");

-- CreateIndex
CREATE UNIQUE INDEX "marca_movil_marcacion_id_key" ON "marca_movil"("marcacion_id");

-- CreateIndex
CREATE INDEX "marca_movil_empresa_id_estado_idx" ON "marca_movil"("empresa_id", "estado");

-- CreateIndex
CREATE INDEX "marca_movil_empleado_id_hora_idx" ON "marca_movil"("empleado_id", "hora");

-- AddForeignKey
ALTER TABLE "sesion" ADD CONSTRAINT "sesion_celular_id_fkey" FOREIGN KEY ("celular_id") REFERENCES "celular"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "celular" ADD CONSTRAINT "celular_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "celular" ADD CONSTRAINT "celular_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "celular" ADD CONSTRAINT "celular_resuelto_por_id_fkey" FOREIGN KEY ("resuelto_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marca_movil" ADD CONSTRAINT "marca_movil_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marca_movil" ADD CONSTRAINT "marca_movil_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marca_movil" ADD CONSTRAINT "marca_movil_marcacion_id_fkey" FOREIGN KEY ("marcacion_id") REFERENCES "marcacion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marca_movil" ADD CONSTRAINT "marca_movil_celular_id_fkey" FOREIGN KEY ("celular_id") REFERENCES "celular"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marca_movil" ADD CONSTRAINT "marca_movil_revisado_por_id_fkey" FOREIGN KEY ("revisado_por_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

