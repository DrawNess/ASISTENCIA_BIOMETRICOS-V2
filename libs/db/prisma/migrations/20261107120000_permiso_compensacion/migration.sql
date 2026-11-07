-- La compensación (ADR-107): permiso en día laboral que RR.HH. da por un buen trabajo. Se paga normal.
ALTER TYPE "TipoPermiso" ADD VALUE IF NOT EXISTS 'compensacion';
