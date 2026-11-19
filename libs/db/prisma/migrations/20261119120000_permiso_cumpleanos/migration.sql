-- Medio dia de cumpleanos (ADR-128, 2026-11-19): permiso con goce de medio dia, uno por cumpleanos.
ALTER TYPE "TipoPermiso" ADD VALUE IF NOT EXISTS 'cumpleanos';
