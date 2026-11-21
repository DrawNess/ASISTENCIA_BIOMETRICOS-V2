-- Canal de personas del ERP (2026-11-21): unidad, puesto del organigrama y huella de la foto.
ALTER TABLE "erp_vinculo" ADD COLUMN "unidad" TEXT;
ALTER TABLE "erp_vinculo" ADD COLUMN "puesto" TEXT;
ALTER TABLE "erp_vinculo" ADD COLUMN "puesto_id" TEXT;
ALTER TABLE "erp_vinculo" ADD COLUMN "foto_sha" TEXT;
