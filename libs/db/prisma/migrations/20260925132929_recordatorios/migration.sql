-- AlterTable
ALTER TABLE "evento" ADD COLUMN     "recordatorios" INTEGER[] DEFAULT ARRAY[1440, 15]::INTEGER[];

-- AlterTable
ALTER TABLE "notificacion_outbox" ADD COLUMN     "programado_para" TIMESTAMPTZ(6);

-- CreateIndex
CREATE INDEX "notificacion_outbox_estado_programado_para_idx" ON "notificacion_outbox"("estado", "programado_para");
