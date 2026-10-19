-- Push con Firebase (ADR-077): el token de cada celular y la marca de que el aviso ya salio por push.

-- AlterTable
ALTER TABLE "celular" ADD COLUMN "push_token" TEXT,
ADD COLUMN "push_actualizado" TIMESTAMPTZ(6);

-- AlterTable
ALTER TABLE "notificacion_outbox" ADD COLUMN "push_enviado" TIMESTAMPTZ(6);

-- Lo que ya estaba en la campanita no se manda por push al estrenar la funcion.
UPDATE "notificacion_outbox" SET "push_enviado" = CURRENT_TIMESTAMP WHERE "canal" = 'inapp';

-- CreateIndex
CREATE INDEX "notificacion_outbox_canal_estado_push_enviado_idx" ON "notificacion_outbox"("canal", "estado", "push_enviado");
