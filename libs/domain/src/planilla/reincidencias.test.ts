import { describe, expect, it } from 'vitest';
import { alertaOmisiones, alertaReincidencia, escalaDeErp, escalonDe, ESCALA_OMISIONES, llegaAlUltimoTramo, type DiaParaOmision } from './reincidencias';

const dia = (fecha: string, cambios: Partial<DiaParaOmision> = {}): DiaParaOmision => ({
  fecha,
  laborable: true,
  feriado: false,
  justificado: false,
  nMarcas: 4,
  retrasoMin: 0,
  tardeMin: 0,
  marcasFaltantes: 0,
  ...cambios,
});

describe('omision de marca', () => {
  it('cuenta solo los dias con alguna marca y alguna faltante', () => {
    const dias = [
      dia('2026-11-02', { nMarcas: 3, marcasFaltantes: 1 }),
      dia('2026-11-03', { nMarcas: 0, marcasFaltantes: 4 }), // inasistencia, no omision
      dia('2026-11-04', { nMarcas: 2, marcasFaltantes: 2, justificado: true }),
      dia('2026-11-05', { nMarcas: 3, marcasFaltantes: 1, laborable: false }),
      dia('2026-11-06', { nMarcas: 1, marcasFaltantes: 3 }),
      dia('2026-11-07', { nMarcas: 3, marcasFaltantes: 1, sinDatosDelEquipo: true }),
    ];
    const a = alertaOmisiones(dias);
    expect(a.cuentan).toEqual(['2026-11-02', '2026-11-06']);
    expect(a.escalon).toMatchObject({ veces: 2, dias: 0.5 });
  });

  it('una sola omision no tiene sancion; cuatro es causal de destitucion', () => {
    expect(escalonDe(1, ESCALA_OMISIONES)).toBeNull();
    expect(escalonDe(3, ESCALA_OMISIONES)?.dias).toBe(2);
    expect(escalonDe(6, ESCALA_OMISIONES)).toMatchObject({ veces: 4, destitucion: true });
  });
});

describe('reincidencia en atrasos', () => {
  it('cuenta los meses que pasan de 120 minutos', () => {
    expect(llegaAlUltimoTramo(120)).toBe(false);
    expect(llegaAlUltimoTramo(121)).toBe(true);
    const a = alertaReincidencia({ '2026-03': 150, '2026-07': 60, '2026-11': 121 });
    expect(a.cuentan).toEqual(['2026-03', '2026-11']);
    expect(a.escalon).toMatchObject({ veces: 2, dias: 6 });
    expect(alertaReincidencia({ '2026-03': 150 }).escalon).toBeNull();
  });
});

describe('escalaDeErp', () => {
  it('lee la escala del ERP y rechaza una mal formada', () => {
    const e = escalaDeErp([
      { days: 0, times: 3, article: 'Art. 47', dismissal: 1 },
      { days: 6, times: 2, article: 'Art. 46 V', dismissal: 0 },
    ]);
    expect(e).toEqual([
      { veces: 2, dias: 6, articulo: 'Art. 46 V', destitucion: false },
      { veces: 3, dias: 0, articulo: 'Art. 47', destitucion: true },
    ]);
    expect(escalaDeErp([{ days: 1 }])).toBeNull();
    expect(escalaDeErp(null)).toBeNull();
  });
});
