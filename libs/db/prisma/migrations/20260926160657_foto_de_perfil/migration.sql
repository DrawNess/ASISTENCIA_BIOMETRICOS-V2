-- CreateTable
CREATE TABLE "empleado_foto" (
    "empleado_id" INTEGER NOT NULL,
    "mime" TEXT NOT NULL,
    "datos" BYTEA NOT NULL,
    "actualizado" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "empleado_foto_pkey" PRIMARY KEY ("empleado_id")
);

-- AddForeignKey
ALTER TABLE "empleado_foto" ADD CONSTRAINT "empleado_foto_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE CASCADE ON UPDATE CASCADE;
