-- DropForeignKey
ALTER TABLE "documento_empleado" DROP CONSTRAINT "documento_empleado_empleado_id_fkey";

-- AlterTable
ALTER TABLE "erp_vinculo" DROP COLUMN "datos_erp";

-- DropTable
DROP TABLE "documento_empleado";

-- CreateTable
CREATE TABLE "empleado_requisito" (
    "empleado_id" INTEGER NOT NULL,
    "requisito" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "actualizado_por_id" INTEGER,
    "actualizado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "empleado_requisito_pkey" PRIMARY KEY ("empleado_id","requisito")
);

-- AddForeignKey
ALTER TABLE "empleado_requisito" ADD CONSTRAINT "empleado_requisito_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

