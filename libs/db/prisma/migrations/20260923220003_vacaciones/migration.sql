-- CreateEnum
CREATE TYPE "Genero" AS ENUM ('femenino', 'masculino', 'otro');

-- CreateEnum
CREATE TYPE "VacacionAjusteTipo" AS ENUM ('tomada_previa', 'saldo_inicial', 'correccion', 'compensacion');

-- AlterEnum
ALTER TYPE "TipoPermiso" ADD VALUE 'a_cuenta_vacacion';

-- AlterTable
ALTER TABLE "empleado_ficha" ADD COLUMN     "genero" "Genero",
ADD COLUMN     "salario_basico" DECIMAL(12,2);

-- CreateTable
CREATE TABLE "vacacion_ajuste" (
    "id" SERIAL NOT NULL,
    "empresa_id" INTEGER NOT NULL,
    "empleado_id" INTEGER NOT NULL,
    "gestion" INTEGER,
    "dias" DECIMAL(5,1) NOT NULL,
    "tipo" "VacacionAjusteTipo" NOT NULL,
    "motivo" TEXT NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vacacion_ajuste_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vacacion_ajuste_empleado_id_creado_idx" ON "vacacion_ajuste"("empleado_id", "creado");

-- AddForeignKey
ALTER TABLE "vacacion_ajuste" ADD CONSTRAINT "vacacion_ajuste_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "empresa"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vacacion_ajuste" ADD CONSTRAINT "vacacion_ajuste_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vacacion_ajuste" ADD CONSTRAINT "vacacion_ajuste_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
