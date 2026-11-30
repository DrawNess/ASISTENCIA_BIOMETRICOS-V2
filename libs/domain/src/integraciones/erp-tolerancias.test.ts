import { describe, expect, it } from 'vitest';
import { leerToleranciasDiaErp } from './erp-tolerancias';

describe('tolerancias de un dia del ERP (ADR-134)', () => {
  it('lee la lista, con todo el dia como null', () => {
    const r = leerToleranciasDiaErp({
      version: 'v1',
      tolerance_days: [
        { id: 'TD-00001', date_from: '2026-11-30', date_to: '2026-11-30', reason: 'Paro', minutes: 30, units: ['LPZ'], employees: ['HR-EMP-00001', 'HR-EMP-00001'] },
        { id: 'TD-00002', date_from: '2026-12-02', reason: 'Marcha', minutes: null },
      ],
    });
    expect(r.ok && !r.sinCambios && r.tolerancias.tolerancias).toEqual([
      { id: 'TD-00001', desde: '2026-11-30', hasta: '2026-11-30', motivo: 'Paro', minutos: 30, unidades: ['LPZ'], areas: [], empleados: ['HR-EMP-00001'], creadoPor: null },
      { id: 'TD-00002', desde: '2026-12-02', hasta: '2026-12-02', motivo: 'Marcha', minutos: null, unidades: [], areas: [], empleados: [], creadoPor: null },
    ]);
  });

  it('sin cambios', () => {
    expect(leerToleranciasDiaErp({ version: 'v1', unchanged: true })).toEqual({ ok: true, sinCambios: true, version: 'v1' });
  });

  it('una mal formada no se toma', () => {
    expect(leerToleranciasDiaErp({ version: 'v1', tolerance_days: [{ id: 'TD-1', date_from: '2026-12-02', date_to: '2026-12-01' }] }).ok).toBe(false);
    expect(leerToleranciasDiaErp({ version: 'v1', tolerance_days: [{ id: 'TD-1', date_from: '2026-12-02', minutes: 'mucho' }] }).ok).toBe(false);
  });
});
