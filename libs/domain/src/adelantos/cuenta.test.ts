import { describe, expect, it } from 'vitest';
import { cuadra, estadoDeCuenta } from './cuenta';

describe('estado de cuenta (ADR-064)', () => {
  it('un préstamo de 1000 en 2 cuotas: pago, cuotas mandadas y descontadas', () => {
    const c = estadoDeCuenta([
      { tipo: 'cuota_descontada', fecha: '2026-10-31T16:00:00Z', monto: 500, mes: '2026-10' },
      { tipo: 'pago', fecha: '2026-09-20T16:00:00Z', monto: 1000 },
      { tipo: 'cuota_mandada', fecha: '2026-09-28T16:00:00Z', monto: 500, mes: '2026-09' },
      { tipo: 'cuota_descontada', fecha: '2026-09-30T16:00:00Z', monto: 500, mes: '2026-09' },
      { tipo: 'cuota_mandada', fecha: '2026-10-28T16:00:00Z', monto: 500, mes: '2026-10' },
    ]);
    expect(c.filas.map((f) => [f.tipo, f.saldo])).toEqual([
      ['pago', 1000],
      ['cuota_mandada', 1000],
      ['cuota_descontada', 500],
      ['cuota_mandada', 500],
      ['cuota_descontada', 0],
    ]);
    expect(c).toMatchObject({ pagado: 1000, descontado: 1000, devueltoEnCaja: 0, programado: 0, debe: 0 });
  });

  it('lo mandado a una planilla sin confirmar queda "programado"; la devolución en caja baja la deuda', () => {
    const c = estadoDeCuenta([
      { tipo: 'pago', fecha: '2026-09-20T16:00:00Z', monto: 3000 },
      { tipo: 'devolucion', fecha: '2026-10-02T16:00:00Z', monto: 800 },
      { tipo: 'cuota_mandada', fecha: '2026-10-28T16:00:00Z', monto: 500, mes: '2026-10' },
    ]);
    expect(c).toMatchObject({ pagado: 3000, devueltoEnCaja: 800, programado: 500, debe: 2200 });
  });

  it('una cuota que quedó fuera de su boleta no baja la deuda ni sigue programada', () => {
    const c = estadoDeCuenta([
      { tipo: 'pago', fecha: '2026-09-20T16:00:00Z', monto: 1000 },
      { tipo: 'cuota_mandada', fecha: '2026-09-28T16:00:00Z', monto: 500, mes: '2026-09' },
      { tipo: 'cuota_fuera', fecha: '2026-10-01T16:00:00Z', monto: 500, mes: '2026-09' },
    ]);
    expect(c).toMatchObject({ programado: 0, debe: 1000 });
  });

  it('el mismo día va primero el pago, aunque la cuota se haya mandado esa mañana', () => {
    // El pago del ERP llega sin hora (12:00 en La Paz); la cuota se mandó a las 11:17.
    const c = estadoDeCuenta([
      { tipo: 'cuota_mandada', fecha: '2026-11-03T15:17:00Z', monto: 200, mes: '2026-11' },
      { tipo: 'pago', fecha: '2026-11-03T16:00:00Z', monto: 600 },
      { tipo: 'cuota_descontada', fecha: '2026-11-30T12:00:00Z', monto: 200, mes: '2026-11' },
    ]);
    expect(c.filas.map((f) => [f.tipo, f.saldo])).toEqual([
      ['pago', 600],
      ['cuota_mandada', 600],
      ['cuota_descontada', 400],
    ]);
  });

  it('el día es el de La Paz: lo mandado a las 21:00 no pasa al día siguiente', () => {
    // 21:00 del 3 en La Paz es la 01:00 del 4 en UTC; el pago del 4 va después.
    const c = estadoDeCuenta([
      { tipo: 'pago', fecha: '2026-11-04T16:00:00Z', monto: 300 },
      { tipo: 'cuota_fuera', fecha: '2026-11-04T01:00:00Z', monto: 100, mes: '2026-10' },
    ]);
    expect(c.filas.map((f) => f.tipo)).toEqual(['cuota_fuera', 'pago']);
  });

  it('cuadra con el adelanto al centavo', () => {
    const c = estadoDeCuenta([
      { tipo: 'pago', fecha: '2026-09-20T16:00:00Z', monto: 1000 },
      { tipo: 'cuota_descontada', fecha: '2026-09-30T16:00:00Z', monto: 333.33 },
    ]);
    expect(cuadra(c, { monto: 1000, devuelto: 333.33, pagado: true })).toBe(true);
    expect(cuadra(c, { monto: 1000, devuelto: 0, pagado: true })).toBe(false);
    expect(cuadra(estadoDeCuenta([]), { monto: 1000, devuelto: 0, pagado: false })).toBe(true);
  });
});
