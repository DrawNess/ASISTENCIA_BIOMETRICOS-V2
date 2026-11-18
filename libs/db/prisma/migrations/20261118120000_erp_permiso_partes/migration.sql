-- ADR-123: una vacacion que cruza un asueto de dia completo se manda al ERP partida
-- alrededor de el, asi que un permiso puede tener varias licencias (parte 0, 1, ...).
ALTER TABLE "erp_permiso" ADD COLUMN "parte" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "erp_permiso" DROP CONSTRAINT "erp_permiso_pkey";
ALTER TABLE "erp_permiso" ADD CONSTRAINT "erp_permiso_pkey" PRIMARY KEY ("permiso_id", "parte");
