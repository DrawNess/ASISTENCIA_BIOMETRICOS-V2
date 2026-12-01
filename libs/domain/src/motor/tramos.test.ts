import { describe, expect, it } from 'vitest';
import { calcularDia, eventosDeBloques, marcasSinRepetir, tramosExtraDeHoras } from './index';
import type { MarcaDia, ReglasDia } from './tipos';

const REGLAS: ReglasDia = {
  toleranciaEntradaMin: 5,
  toleranciaAlmuerzoMin: 0,
  ventanaEntradaMin: 180,
  ventanaAlmuerzoMin: 90,
  ventanaSalidaMin: 180,
  primeraMarcaEsEntrada: true,
};
const NUEVAS: ReglasDia = { ...REGLAS, salidaTardia: true };

const SEMANA = eventosDeBloques(
  [
    { inicio: '08:40', fin: '13:00' },
    { inicio: '14:00', fin: '18:30' },
  ],
  NUEVAS,
);
const SABADO = eventosDeBloques([{ inicio: '08:40', fin: '13:00' }], NUEVAS);

const m = (...horas: string[]): MarcaDia[] => horas.map((hora) => ({ hora: hora.length === 5 ? `${hora}:00` : hora }));
const dia = (eventos: typeof SEMANA, marcas: MarcaDia[], reglas = NUEVAS) =>
  calcularDia({ eventos, laborable: true, feriado: false, marcas, reglas });
const marcaDe = (d: ReturnType<typeof dia>, rol: string) => d.eventos.find((e) => e.rol === rol)?.marcaHora ?? null;
const extra = (horas: string[], salida: string | null) => tramosExtraDeHoras(m(...horas), salida);

describe('tramos extra (ADR-132)', () => {
  it('sabado de feria: la tarde despues del almuerzo es extra, sin hora fija', () => {
    expect(extra(['08:40', '13:00', '14:00', '18:30'], '13:00:00').horas).toBe(4.5);
    expect(extra(['08:40', '13:00', '16:00', '22:00'], '13:00:00').horas).toBe(6);
  });

  it('almorzar a las 15:00 tambien cuenta lo de la manana despues de las 13:00', () => {
    const r = extra(['08:40', '15:00', '16:00', '22:00'], '13:00:00');
    expect(r.tramos.map((t) => [t.desde, t.hasta])).toEqual([
      ['13:00:00', '15:00:00'],
      ['16:00:00', '22:00:00'],
    ]);
    expect(r.horas).toBe(8);
  });

  it('sabado sin almuerzo: de las 13:00 a la salida', () => {
    expect(extra(['08:40', '18:00'], '13:00:00').horas).toBe(5);
  });

  it('domingo sin horario: todo lo trabajado, con su almuerzo', () => {
    expect(extra(['09:00', '13:00', '15:00', '19:00'], null).horas).toBe(8);
  });

  it('entre semana: el tramo de la 5.a y la 6.a marca', () => {
    expect(extra(['08:40', '13:00', '14:00', '18:30', '20:00', '23:00'], '18:30:00').horas).toBe(3);
  });

  it('una entrada sin su salida no cuenta y queda abierta', () => {
    const r = extra(['08:40', '13:00', '14:00'], '13:00:00');
    expect(r.horas).toBe(0);
    expect(r.abierta).toBe(true);
  });

  it('pasada la medianoche cuenta hasta la marca de la madrugada', () => {
    const r = tramosExtraDeHoras([{ hora: '09:00:00' }, { hora: '13:00:00' }, { hora: '15:00:00' }, { hora: '00:30:00', diaOffset: 1 }], null);
    expect(r.horas).toBe(13.5);
    expect(r.tramos[1]!.hasta).toBe('00:30:00');
  });

  it('dos marcas a menos de 5 minutos son una (el reloj y el celular juntos)', () => {
    expect(marcasSinRepetir([541, 545, 852, 877])).toEqual([541, 852, 877]);
    expect(extra(['08:35', '13:01', '13:01', '14:00', '18:00'], '13:00:00').horas).toBe(4);
  });
});

describe('salida tardia (ADR-132)', () => {
  it('la salida de una feria a las 23:34 cuenta como salida', () => {
    const d = dia(SEMANA, m('10:29:51', '23:34:42'));
    expect(marcaDe(d, 'salida_jornada')).toBe('23:34:42');
    expect(d.huerfanas).toEqual([]);
    expect(d.extrasSalidaHoras).toBeCloseTo(5.08, 2);
  });

  it('antes de la fecha (sin la regla) esa marca no la toma la salida', () => {
    const d = dia(SEMANA, m('10:29:51', '23:34:42'), REGLAS);
    expect(marcaDe(d, 'salida_jornada')).toBe(null);
    expect(d.huerfanas).toEqual(['23:34:42']);
  });

  it('sabado: la marca de las 13:00 cierra la manana y la tarde queda como marcas extra', () => {
    const d = dia(SABADO, m('08:40', '13:00', '14:00', '18:30'));
    expect(marcaDe(d, 'salida_jornada')).toBe('13:00:00');
    expect(d.huerfanas).toEqual(['14:00:00', '18:30:00']);
    expect(d.horasTrabajadas).toBeCloseTo(4.33, 2);
  });

  it('sabado con almuerzo a las 16:30: esa marca cierra la manana', () => {
    const d = dia(SABADO, m('08:40', '16:30', '17:30', '22:00'));
    expect(marcaDe(d, 'salida_jornada')).toBe('16:30:00');
    expect(d.huerfanas).toEqual(['17:30:00', '22:00:00']);
  });

  it('dos marcas tardias sin salida: la ultima es la salida', () => {
    const d = dia(SEMANA, m('08:40', '13:00', '14:00', '22:00', '23:00'));
    expect(marcaDe(d, 'salida_jornada')).toBe('23:00:00');
    expect(d.huerfanas).toEqual(['22:00:00']);
  });
});

describe('la marca que elige RR.HH. (ADR-132)', () => {
  it('va a su evento aunque este lejos', () => {
    const marcas: MarcaDia[] = [...m('08:40', '13:00', '14:00', '18:30'), { hora: '23:10:00', rol: 'salida_jornada' }];
    const d = dia(SEMANA, marcas);
    expect(marcaDe(d, 'salida_jornada')).toBe('23:10:00');
    expect(d.huerfanas).toEqual(['18:30:00']);
  });

  it('la entrada elegida no la cambia la regla de la primera marca', () => {
    const marcas: MarcaDia[] = [{ hora: '07:00:00', rol: 'entrada_jornada' }, ...m('13:00', '14:00', '18:30')];
    const d = dia(SEMANA, marcas);
    expect(marcaDe(d, 'entrada_jornada')).toBe('07:00:00');
    expect(d.entradaTardia).toBe(false);
  });
});

describe('acomodar las marcas (ADR-136)', () => {
  it('RR.HH. pone cada marca en su lugar, tambien la vuelta del almuerzo', () => {
    const marcas: MarcaDia[] = [
      { hora: '08:51:00', rol: 'entrada_jornada' },
      { hora: '12:59:00', rol: 'salida_descanso' },
      { hora: '14:05:00', rol: 'entrada_descanso' },
      { hora: '21:34:00', rol: 'salida_jornada' },
    ];
    const d = dia(SEMANA, marcas, REGLAS);
    expect(d.eventos.map((e) => e.marcaHora)).toEqual(['08:51:00', '12:59:00', '14:05:00', '21:34:00']);
    expect(d.retrasoMin).toBe(6);
    expect(d.regresoTardeAlmuerzoMin).toBe(5);
  });

  it('la marca extra no ocupa ningun lugar, ni la salida tardia', () => {
    const marcas: MarcaDia[] = [...m('08:40', '13:00', '14:00'), { hora: '20:00:00', rol: 'extra' }];
    const d = dia(SEMANA, marcas);
    expect(marcaDe(d, 'salida_jornada')).toBe(null);
    expect(d.huerfanas).toEqual(['20:00:00']);
  });

  it('el almuerzo corrido el sabado se lee por tramos: desde las 13:00, menos el almuerzo', () => {
    expect(extra(['08:40', '14:00', '15:00', '19:00'], '13:00:00').horas).toBe(5);
  });
});
