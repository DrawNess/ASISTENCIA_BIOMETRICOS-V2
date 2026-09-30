import { describe, expect, it } from 'vitest';
import { equipoParaErp, horaParaErp } from './erp-marcas';

describe('horaParaErp', () => {
  it('escribe la hora de La Paz (UTC-4) sin zona, como la guarda el ERP', () => {
    expect(horaParaErp(new Date('2026-09-23T13:22:04Z'), 'America/La_Paz')).toBe('2026-09-23 09:22:04');
  });

  it('pasada la medianoche UTC sigue siendo el día anterior en La Paz', () => {
    expect(horaParaErp(new Date('2026-01-01T02:05:00Z'), 'America/La_Paz')).toBe('2025-12-31 22:05:00');
  });

  it('medianoche local es 00, no 24', () => {
    expect(horaParaErp(new Date('2026-03-10T04:00:00Z'), 'America/La_Paz')).toBe('2026-03-10 00:00:00');
  });
});

describe('equipoParaErp', () => {
  it('el equipo por su nombre, o su número de serie', () => {
    expect(equipoParaErp({ sucursal: 'LPZ', origen: 'biometrico', alias: 'Puerta principal', sn: 'SPK1' })).toBe('LPZ · Puerta principal');
    expect(equipoParaErp({ sucursal: 'STCZ', origen: 'biometrico', alias: null, sn: 'SPK7250200016' })).toBe('STCZ · SPK7250200016');
  });

  it('las marcas a mano dicen de dónde son', () => {
    expect(equipoParaErp({ sucursal: 'LPZ', origen: 'manual' })).toBe('LPZ · manual');
  });
});
