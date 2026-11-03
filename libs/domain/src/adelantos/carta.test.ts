import { describe, expect, it } from 'vitest';
import { ciudadDeSucursal, cuotasDeLaCarta, sumarMeses } from './carta';

describe('carta del anticipo o préstamo (ADR-102)', () => {
  it('las cuotas con su mes, pasando de año, y la última con el redondeo', () => {
    expect(cuotasDeLaCarta(1000, 3, '2026-11')).toEqual([
      { numero: 1, mes: '2026-11', monto: 333.33 },
      { numero: 2, mes: '2026-12', monto: 333.33 },
      { numero: 3, mes: '2027-01', monto: 333.34 },
    ]);
    expect(cuotasDeLaCarta(5000, 6, '2026-11').at(-1)).toEqual({ numero: 6, mes: '2027-04', monto: 833.35 });
  });

  it('un anticipo es una sola cuota, del mes del pedido', () => {
    expect(cuotasDeLaCarta(500, 1, '2026-10')).toEqual([{ numero: 1, mes: '2026-10', monto: 500 }]);
  });

  it('sumar meses', () => {
    expect(sumarMeses('2026-12', 1)).toBe('2027-01');
    expect(sumarMeses('2026-01', 11)).toBe('2026-12');
    expect(sumarMeses('2026-05', 24)).toBe('2028-05');
  });

  it('la ciudad sale de la sucursal', () => {
    expect(ciudadDeSucursal('SANTA-CRUZ')).toBe('Santa Cruz');
    expect(ciudadDeSucursal('STCZ')).toBe('Santa Cruz');
    expect(ciudadDeSucursal('COCHABAMBA')).toBe('Cochabamba');
    expect(ciudadDeSucursal('CEIBO-EL_ALTO')).toBe('El Alto');
    expect(ciudadDeSucursal('OFICINA_CENTRAL', 'Oficina central')).toBe('La Paz');
  });
});
