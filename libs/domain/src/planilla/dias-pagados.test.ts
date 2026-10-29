import { describe, expect, it } from 'vitest';
import { diasPagadosMes30, diasSinGoceMes30, horasSinGoceMes } from './dias-pagados';

describe('días sin goce en el mes de 30 (como la planilla del ERP)', () => {
  it('cuenta los días del permiso', () => {
    expect(diasSinGoceMes30([{ desde: '2026-10-05', hasta: '2026-10-07' }], '2026-10')).toBe(3);
    expect(diasPagadosMes30([{ desde: '2026-10-05', hasta: '2026-10-07' }], '2026-10')).toBe(27);
  });

  it('no cuenta dos veces los días que se solapan', () => {
    const p = [
      { desde: '2026-10-05', hasta: '2026-10-08' },
      { desde: '2026-10-07', hasta: '2026-10-10' },
    ];
    expect(diasSinGoceMes30(p, '2026-10')).toBe(6);
  });

  it('el día 31 no cuenta', () => {
    expect(diasSinGoceMes30([{ desde: '2026-10-31', hasta: '2026-10-31' }], '2026-10')).toBe(0);
    expect(diasSinGoceMes30([{ desde: '2026-10-29', hasta: '2026-11-02' }], '2026-10')).toBe(2);
  });

  it('solo cuenta lo del mes pedido', () => {
    expect(diasSinGoceMes30([{ desde: '2026-10-29', hasta: '2026-11-02' }], '2026-11')).toBe(2);
    expect(diasSinGoceMes30([{ desde: '2026-09-01', hasta: '2026-09-10' }], '2026-10')).toBe(0);
  });

  it('febrero que termina sin goce se completa hasta el 30', () => {
    expect(diasSinGoceMes30([{ desde: '2026-02-27', hasta: '2026-02-28' }], '2026-02')).toBe(4);
    expect(diasSinGoceMes30([{ desde: '2028-02-28', hasta: '2028-03-01' }], '2028-02')).toBe(3);
    expect(diasSinGoceMes30([{ desde: '2026-02-10', hasta: '2026-02-12' }], '2026-02')).toBe(3);
  });

  it('un mes entero son 30 días y no paga nada', () => {
    expect(diasSinGoceMes30([{ desde: '2026-10-01', hasta: '2026-10-31' }], '2026-10')).toBe(30);
    expect(diasSinGoceMes30([{ desde: '2026-02-01', hasta: '2026-02-28' }], '2026-02')).toBe(30);
    expect(diasPagadosMes30([{ desde: '2026-01-15', hasta: '2026-03-15' }], '2026-02')).toBe(0);
  });

  it('el medio día vale 0,5, salvo que el día ya esté entero', () => {
    expect(diasSinGoceMes30([{ desde: '2026-10-05', hasta: '2026-10-05', medioDia: true }], '2026-10')).toBe(0.5);
    expect(
      diasSinGoceMes30(
        [
          { desde: '2026-10-05', hasta: '2026-10-05', medioDia: true },
          { desde: '2026-10-05', hasta: '2026-10-06' },
        ],
        '2026-10',
      ),
    ).toBe(2);
  });
});

describe('horas sin goce del mes (ADR-096, como la boleta del ERP)', () => {
  it('suma las horas de los permisos del mes', () => {
    const h = [
      { fecha: '2026-10-28', horas: 2.5 },
      { fecha: '2026-10-14', horas: 1.25 },
      { fecha: '2026-11-03', horas: 3 },
    ];
    expect(horasSinGoceMes(h, [], '2026-10')).toBe(3.75);
  });

  it('el día 31 no cuenta, y un día entero sin goce no descuenta además horas', () => {
    expect(horasSinGoceMes([{ fecha: '2026-10-31', horas: 2 }], [], '2026-10')).toBe(0);
    expect(horasSinGoceMes([{ fecha: '2026-10-05', horas: 2 }], [{ desde: '2026-10-05', hasta: '2026-10-06' }], '2026-10')).toBe(0);
  });

  it('con medio día sin goce el mismo día, como mucho 4 h; y nunca más de 8 h en un día', () => {
    expect(horasSinGoceMes([{ fecha: '2026-10-05', horas: 6 }], [{ desde: '2026-10-05', hasta: '2026-10-05', medioDia: true }], '2026-10')).toBe(4);
    expect(horasSinGoceMes([{ fecha: '2026-10-05', horas: 5 }, { fecha: '2026-10-05', horas: 5 }], [], '2026-10')).toBe(8);
  });
});
