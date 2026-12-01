import { describe, expect, it } from 'vitest';
import { leerCorreccionesErp } from './erp-correcciones';

describe('correcciones de marca del ERP (ADR-136)', () => {
  it('lee las cuatro marcas y la extra', () => {
    const r = leerCorreccionesErp({
      version: 'v1',
      adjustments: [
        { id: 'a1b2', employee: 'HR-EMP-00001', date: '2026-11-26', slot: 'entrada_almuerzo', time: '14:00', reason: 'Olvido', created_by: 'RRHH', created_at: '2026-12-01T10:00:00-04:00' },
        { id: 'c3d4', employee: null, app_employee: 99, date: '2026-11-26', slot: 'extra', hours: 3.07, created_at: '2026-12-01T10:05:00-04:00' },
      ],
    });
    expect(r.ok && !r.sinCambios && r.correcciones.correcciones.map((c) => [c.lugar, c.hora, c.horas, c.empleado, c.empleadoApp])).toEqual([
      ['entrada_almuerzo', '14:00', null, 'HR-EMP-00001', null],
      ['extra', null, 3.07, null, 99],
    ]);
  });

  it('sin cambios y mal formadas', () => {
    expect(leerCorreccionesErp({ version: 'v1', unchanged: true })).toEqual({ ok: true, sinCambios: true, version: 'v1' });
    expect(leerCorreccionesErp({ version: 'v1', adjustments: [{ id: 'x', employee: 'E', date: '2026-11-26', slot: 'cena', time: '14:00', created_at: '2026-12-01T10:00:00-04:00' }] }).ok).toBe(false);
    expect(leerCorreccionesErp({ version: 'v1', adjustments: [{ id: 'x', employee: 'E', date: '2026-11-26', slot: 'salida', time: '25:00', created_at: '2026-12-01T10:00:00-04:00' }] }).ok).toBe(false);
  });
});
