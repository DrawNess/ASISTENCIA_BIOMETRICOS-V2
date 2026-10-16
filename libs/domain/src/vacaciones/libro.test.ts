import { describe, expect, it } from 'vitest';
import { calcularSaldoVacaciones, duodecimas, type AjusteVacacion, type ConsumoVacacion } from './saldo';
import { libroVacaciones } from './libro';

/**
 * El kardex historico en papel de RRHH: ingreso 01/03/2023, corte 28/09/2026,
 * con los dias hábiles como estan escritos en el papel.
 */
const vac = (id: number, desde: string, hasta: string, dias: number, colectiva = false): ConsumoVacacion => ({
  id,
  desde,
  hasta,
  medioDia: false,
  tipo: 'vacacion',
  diasHabiles: dias,
  colectiva,
});
const CONSUMOS: ConsumoVacacion[] = [
  vac(3, '2025-08-08', '2025-08-13', 5),
  vac(4, '2025-12-02', '2025-12-06', 5),
  vac(5, '2025-12-31', '2026-01-03', 2, true),
  vac(6, '2026-04-04', '2026-04-04', 1, true),
  vac(7, '2026-06-06', '2026-06-06', 1, true),
  vac(8, '2026-06-29', '2026-07-04', 6),
  vac(9, '2026-07-06', '2026-07-10', 4),
];
const AJUSTES: AjusteVacacion[] = [
  { id: 1, gestion: 2, dias: -11, tipo: 'tomada_previa', motivo: 'Según crónica laboral de 30/05/2025', creado: '2026-09-28' },
];
const HOY = '2026-09-28';

describe('duodecimas', () => {
  it('meses cumplidos mas dias en 30 avos: del 01/03 al 28/09 son 6 meses y 27 dias', () => {
    expect(duodecimas(15, '2026-03-01', '2026-09-28')).toBe(8.63);
    expect(duodecimas(15, '2026-03-01', '2026-09-01')).toBe(7.5);
    expect(duodecimas(15, '2026-03-01', '2026-03-01')).toBe(0);
    expect(duodecimas(20, '2026-01-31', '2026-03-01')).toBe(Math.round((20 / 12) * (1 + 1 / 30) * 100) / 100);
  });
});

describe('libroVacaciones (el kardex en papel)', () => {
  const resumen = calcularSaldoVacaciones({ fechaIngreso: '2023-03-01', hoy: HOY, consumos: CONSUMOS, ajustes: AJUSTES });
  const libro = libroVacaciones(resumen, CONSUMOS, AJUSTES, HOY);

  it('cada gestion va de la fecha de ingreso al dia anterior al aniversario', () => {
    expect(libro.filas.map((f) => `${f.desde} al ${f.hasta}`)).toEqual([
      '2023-03-01 al 2024-02-29',
      '2024-03-01 al 2025-02-28',
      '2025-03-01 al 2026-02-28',
      '2026-03-01 al 2027-02-28',
    ]);
    expect(libro.filas.map((f) => f.antiguedad)).toEqual([1, 2, 3, 4]);
  });

  it('saldo anterior, generados, total, gozados y saldo, como el resumen del papel', () => {
    const t = libro.filas.map((f) => [f.saldoAnterior, f.generados, f.totalDisponible, f.gozados, f.saldo]);
    expect(t).toEqual([
      [0, 15, 15, 0, 15],
      [15, 15, 30, 11, 19],
      [19, 15, 34, 12, 22],
      [22, 8.63, 30.63, 12, 18.63],
    ]);
    expect(libro.filas[3]!.enCurso).toBe(true);
  });

  it('el saldo final es el saldo con duodecimas: 18,63', () => {
    expect(libro.saldo).toBe(18.63);
    expect(resumen.saldoConDuodecimas).toBe(18.63);
    expect(resumen.saldo).toBe(10); // 45 ganados - 35 gozados: lo que ya puede pedir
    expect(resumen.proporcionalEnCurso).toBe(8.63);
  });

  it('cada vacacion va a la gestion en la que se tomo, y lo registrado sin fecha a la que eligio RR.HH.', () => {
    expect(libro.gestionDePermiso.get(3)).toBe(3);
    expect(libro.gestionDePermiso.get(5)).toBe(3); // 31/12/2025: gestion 01/03/2025 al 28/02/2026
    expect(libro.gestionDePermiso.get(6)).toBe(4);
    expect(libro.gestionDeAjuste.get(1)).toBe(2);
  });

  it('las vacaciones colectivas no cuentan como periodos del trabajador', () => {
    const enCurso = resumen.enCurso!;
    expect(enCurso.periodos).toBe(2); // 29/06 y 06/07; las dos colectivas no
    expect(resumen.alertas).not.toContain('fraccionamiento');
  });

  it('un ajuste a favor va en su columna, no en gozados', () => {
    const aj: AjusteVacacion[] = [...AJUSTES, { id: 2, gestion: 3, dias: 2, tipo: 'correccion', motivo: 'x', creado: HOY }];
    const r = calcularSaldoVacaciones({ fechaIngreso: '2023-03-01', hoy: HOY, consumos: CONSUMOS, ajustes: aj });
    const l = libroVacaciones(r, CONSUMOS, aj, HOY);
    expect(l.filas[2]).toMatchObject({ ajustes: 2, totalDisponible: 36, gozados: 12, saldo: 24 });
    expect(l.saldo).toBe(20.63);
  });

  it('sin fecha de ingreso no hay filas', () => {
    const r = calcularSaldoVacaciones({ fechaIngreso: null, hoy: HOY, consumos: [], ajustes: [] });
    expect(libroVacaciones(r, [], [], HOY).filas).toEqual([]);
  });
});
