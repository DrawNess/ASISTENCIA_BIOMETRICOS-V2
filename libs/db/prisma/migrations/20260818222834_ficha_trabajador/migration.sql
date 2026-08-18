-- CreateTable
CREATE TABLE "empleado_ficha" (
    "empleado_id" INTEGER NOT NULL,
    "nombres" TEXT,
    "apellido_paterno" TEXT,
    "apellido_materno" TEXT,
    "ci" TEXT,
    "fecha_nacimiento" DATE,
    "estado_civil" TEXT,
    "email_personal" TEXT,
    "email_corporativo" TEXT,
    "telefono" TEXT,
    "direccion" TEXT,
    "direccion_maps" TEXT,
    "cargo" TEXT,
    "fecha_ingreso" DATE,
    "tipo_contrato" TEXT,
    "banco" TEXT,
    "numero_cuenta" TEXT,
    "titular_cuenta" TEXT,
    "foto_url" TEXT,
    "foto_ci_url" TEXT,
    "documentos_url" TEXT,
    "actualizado_por_id" INTEGER,
    "creado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "empleado_ficha_pkey" PRIMARY KEY ("empleado_id")
);

-- CreateTable
CREATE TABLE "contacto_emergencia" (
    "id" SERIAL NOT NULL,
    "empleado_id" INTEGER NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 1,
    "nombre" TEXT NOT NULL,
    "parentesco" TEXT,
    "telefono" TEXT,
    "telefono_alt" TEXT,
    "direccion" TEXT,
    "observacion" TEXT,

    CONSTRAINT "contacto_emergencia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "contacto_emergencia_empleado_id_orden_key" ON "contacto_emergencia"("empleado_id", "orden");

-- AddForeignKey
ALTER TABLE "empleado_ficha" ADD CONSTRAINT "empleado_ficha_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contacto_emergencia" ADD CONSTRAINT "contacto_emergencia_empleado_id_fkey" FOREIGN KEY ("empleado_id") REFERENCES "empleado_ficha"("empleado_id") ON DELETE CASCADE ON UPDATE CASCADE;
