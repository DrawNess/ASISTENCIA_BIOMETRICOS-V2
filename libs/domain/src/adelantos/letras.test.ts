import { describe, expect, it } from 'vitest';
import { enteroEnLetras, montoEnLetras } from './letras';

describe('enteroEnLetras', () => {
  it('unidades, decenas y los de veinte', () => {
    expect(enteroEnLetras(0)).toBe('cero');
    expect(enteroEnLetras(1)).toBe('uno');
    expect(enteroEnLetras(15)).toBe('quince');
    expect(enteroEnLetras(16)).toBe('dieciséis');
    expect(enteroEnLetras(21)).toBe('veintiuno');
    expect(enteroEnLetras(22)).toBe('veintidós');
    expect(enteroEnLetras(30)).toBe('treinta');
    expect(enteroEnLetras(31)).toBe('treinta y uno');
    expect(enteroEnLetras(99)).toBe('noventa y nueve');
  });

  it('centenas', () => {
    expect(enteroEnLetras(100)).toBe('cien');
    expect(enteroEnLetras(101)).toBe('ciento uno');
    expect(enteroEnLetras(115)).toBe('ciento quince');
    expect(enteroEnLetras(500)).toBe('quinientos');
    expect(enteroEnLetras(777)).toBe('setecientos setenta y siete');
    expect(enteroEnLetras(909)).toBe('novecientos nueve');
  });

  it('miles y millones, con "un" y "veintiún"', () => {
    expect(enteroEnLetras(1000)).toBe('mil');
    expect(enteroEnLetras(1001)).toBe('mil uno');
    expect(enteroEnLetras(2000)).toBe('dos mil');
    expect(enteroEnLetras(21000)).toBe('veintiún mil');
    expect(enteroEnLetras(31000)).toBe('treinta y un mil');
    expect(enteroEnLetras(100000)).toBe('cien mil');
    expect(enteroEnLetras(101000)).toBe('ciento un mil');
    expect(enteroEnLetras(1_000_000)).toBe('un millón');
    expect(enteroEnLetras(2_500_000)).toBe('dos millones quinientos mil');
    expect(enteroEnLetras(21_000_021)).toBe('veintiún millones veintiuno');
  });

  it('fuera de rango', () => {
    expect(() => enteroEnLetras(-1)).toThrow();
    expect(() => enteroEnLetras(1_000_000_000)).toThrow();
  });
});

describe('montoEnLetras', () => {
  it('como en un recibo', () => {
    expect(montoEnLetras(2000)).toBe('DOS MIL 00/100 BOLIVIANOS');
    expect(montoEnLetras(1234.5)).toBe('MIL DOSCIENTOS TREINTA Y CUATRO 50/100 BOLIVIANOS');
    expect(montoEnLetras(166.67)).toBe('CIENTO SESENTA Y SEIS 67/100 BOLIVIANOS');
    expect(montoEnLetras(30000)).toBe('TREINTA MIL 00/100 BOLIVIANOS');
    expect(montoEnLetras(0.05)).toBe('CERO 05/100 BOLIVIANOS');
  });
});
