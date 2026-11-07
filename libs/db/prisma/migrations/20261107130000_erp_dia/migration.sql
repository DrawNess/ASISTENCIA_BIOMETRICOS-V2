-- El control diario al ERP (contrato E8, ADR-107): lo mandado por persona del ERP y día.
CREATE TABLE "erp_dia" (
    "empresa_id" INTEGER NOT NULL,
    "erp_empleado" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "huella" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "ultimo_error" TEXT,
    "enviado" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "erp_dia_pkey" PRIMARY KEY ("empresa_id","erp_empleado","fecha")
);

CREATE INDEX "erp_dia_empresa_id_estado_idx" ON "erp_dia"("empresa_id", "estado");
