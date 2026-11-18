import { describe, expect, it } from 'vitest';
import { leerColectivasErp } from './erp-colectivas';

const base = {
  version: 'v1',
  generated_at: '2026-11-18 11:00:00',
  rules: { counts_as_vacation: true, without_balance: 'loan', skip_holidays: true, skip_asuetos: true, skip_rest_days: true, skip_existing_leave: true },
  collective_vacations: [
    { id: 'VC-00001', name: 'Fin de año', detail: 'Cierre de gestión', date_from: '2026-12-28', date_to: '2026-12-31', regularization: 0, employees: ['HR-EMP-00001', 'HR-EMP-00002', 'HR-EMP-00001'], approved_by: 'gerencia@x', approved_at: '2026-11-18 10:00:00' },
  ],
};

describe('leerColectivasErp', () => {
  it('lee las colectivas, sin personas repetidas, y las reglas', () => {
    const r = leerColectivasErp(base);
    expect(r.ok && !r.sinCambios).toBe(true);
    if (!r.ok || r.sinCambios) return;
    expect(r.colectivas.colectivas[0]).toMatchObject({ id: 'VC-00001', desde: '2026-12-28', hasta: '2026-12-31', regularizacion: false, empleados: ['HR-EMP-00001', 'HR-EMP-00002'] });
    expect(r.colectivas.reglas).toMatchObject({ cuentaComoVacacion: true, sinSaldo: 'loan', saltaLicenciasExistentes: true });
  });

  it('sin cambios devuelve solo la version', () => {
    expect(leerColectivasErp({ version: 'v1', unchanged: true })).toEqual({ ok: true, sinCambios: true, version: 'v1' });
  });

  it('rechaza fechas al reves, ids repetidos o sin version', () => {
    const una = base.collective_vacations[0]!;
    expect(leerColectivasErp({ ...base, collective_vacations: [{ ...una, date_to: '2026-12-01' }] }).ok).toBe(false);
    expect(leerColectivasErp({ ...base, collective_vacations: [una, una] }).ok).toBe(false);
    expect(leerColectivasErp({ collective_vacations: [] }).ok).toBe(false);
  });

  it('una lista vacia es valida', () => {
    const r = leerColectivasErp({ ...base, collective_vacations: [] });
    expect(r.ok && !r.sinCambios && r.colectivas.colectivas.length).toBe(0);
  });
});
