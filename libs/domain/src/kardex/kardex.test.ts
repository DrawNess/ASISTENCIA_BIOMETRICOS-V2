import { describe, expect, it } from 'vitest';
import { antiguedad, estadoVencimiento, esCategoriaLegajo, indicadoresAsistencia, mesesDelPeriodo } from './kardex';

describe('antiguedad', () => {
  it('años y meses cumplidos desde el ingreso', () => {
    expect(antiguedad('2023-07-15', '2026-09-30')).toEqual({ anios: 3, meses: 2, dias: 15, texto: '3 años y 2 meses' });
    expect(antiguedad('2026-06-08', '2026-09-30')?.texto).toBe('3 meses');
    expect(antiguedad('2026-09-20', '2026-09-30')?.texto).toBe('10 días');
    expect(antiguedad('2025-09-30', '2026-09-30')?.texto).toBe('1 año');
  });

  it('sin fecha de ingreso, o futura, no hay antigüedad', () => {
    expect(antiguedad(null, '2026-09-30')).toBeNull();
    expect(antiguedad('2026-10-01', '2026-09-30')).toBeNull();
  });

  it('fin de mes: del 31 al 1', () => {
    expect(antiguedad('2026-01-31', '2026-03-01')).toMatchObject({ meses: 1, dias: 1 });
  });
});

describe('indicadoresAsistencia', () => {
  it('asistencia sobre lo que debía venir y puntualidad sobre lo que vino', () => {
    expect(indicadoresAsistencia({ diasConMarca: 18, faltas: 2, retrasoCantidad: 3 })).toEqual({ asistencia: 90, puntualidad: 83.3 });
  });

  it('sin días que contar, sin indicador', () => {
    expect(indicadoresAsistencia({ diasConMarca: 0, faltas: 0, retrasoCantidad: 0 })).toEqual({ asistencia: null, puntualidad: null });
  });
});

describe('mesesDelPeriodo', () => {
  it('cada mes con sus días dentro del período', () => {
    expect(mesesDelPeriodo('2025-11-15', '2026-02-10')).toEqual([
      { mes: '2025-11', desde: '2025-11-15', hasta: '2025-11-30' },
      { mes: '2025-12', desde: '2025-12-01', hasta: '2025-12-31' },
      { mes: '2026-01', desde: '2026-01-01', hasta: '2026-01-31' },
      { mes: '2026-02', desde: '2026-02-01', hasta: '2026-02-10' },
    ]);
  });
});

describe('legajo', () => {
  it('vencido, por vencer (30 días) o vigente', () => {
    expect(estadoVencimiento('2026-09-29', '2026-09-30')).toBe('vencido');
    expect(estadoVencimiento('2026-10-30', '2026-09-30')).toBe('por_vencer');
    expect(estadoVencimiento('2026-12-31', '2026-09-30')).toBe('vigente');
    expect(estadoVencimiento(null, '2026-09-30')).toBeNull();
  });

  it('solo categorías conocidas', () => {
    expect(esCategoriaLegajo('contrato')).toBe(true);
    expect(esCategoriaLegajo('cualquiera')).toBe(false);
  });
});
