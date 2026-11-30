-- ADR-133: quien imprime la asistencia de la sucursal y la hace firmar.
ALTER TABLE "sucursal" ADD COLUMN "firma_usuario_id" INTEGER;
ALTER TABLE "sucursal" ADD CONSTRAINT "sucursal_firma_usuario_id_fkey" FOREIGN KEY ("firma_usuario_id") REFERENCES "usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
