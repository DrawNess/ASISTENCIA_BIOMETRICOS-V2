import { describe, expect, it } from 'vitest';
import {
  calcularDia,
  diaCortoEsMedioDia,
  eventosConPermiso,
  eventosDeBloques,
  minutosCubiertos,
  resumirPeriodo,
  ventanaDeHoras,
  ventanaMedioDia,
} from './index';
import type { Bloque, MarcaDia, ReglasDia } from './tipos';

const REGLAS: ReglasDia = {
  toleranciaEntradaMin: 5,
  toleranciaAlmuerzoMin: 0,
  ventanaEntradaMin: 180,
  ventanaAlmuerzoMin: 90,
  ventanaSalidaMin: 180,
};

/** El horario de oficina de produccion. */
const OFICINA: Bloque[] = [
  { inicio: '08:40', fin: '13:00' },
  { inicio: '14:00', fin: '18:30' },
];

const marcas = (...horas: string[]): MarcaDia[] => horas.map((hora) => ({ hora }));

/** Un dia de oficina con un permiso por horas. */
function conHoras(desde: string, hasta: string, ...horas: string[]) {
  const v = ventanaDeHoras(OFICINA, desde, hasta);
  return calcularDia({
    eventos: eventosConPermiso(OFICINA, v, REGLAS),
    eventosSinPermiso: eventosDeBloques(OFICINA, REGLAS),
    laborable: true,
    feriado: false,
    marcas: marcas(...horas),
    reglas: REGLAS,
  });
}

/** Un dia de oficina con medio dia de permiso. */
function conMedioDia(mitad: 'manana' | 'tarde', ...horas: string[]) {
  const v = ventanaMedioDia(OFICINA, mitad)!;
  return calcularDia({
    eventos: eventosConPermiso(OFICINA, v, REGLAS),
    eventosSinPermiso: eventosDeBloques(OFICINA, REGLAS),
    laborable: true,
    feriado: false,
    marcas: marcas(...horas),
    reglas: REGLAS,
  });
}

describe('ventanas del permiso (ADR-096)', () => {
  it('medio dia con dos bloques: la manana es el primero y la tarde el segundo', () => {
    expect(ventanaMedioDia(OFICINA, 'manana')).toEqual({ desdeMin: 520, hastaMin: 780 });
    expect(ventanaMedioDia(OFICINA, 'tarde')).toEqual({ desdeMin: 840, hastaMin: 1110 });
  });

  it('medio dia con un solo bloque largo: su mitad', () => {
    const corrido: Bloque[] = [{ inicio: '08:40', fin: '18:30' }];
    expect(ventanaMedioDia(corrido, 'manana')).toEqual({ desdeMin: 520, hastaMin: 815 });
    expect(ventanaMedioDia(corrido, 'tarde')).toEqual({ desdeMin: 815, hastaMin: 1110 });
    expect(ventanaMedioDia([], 'tarde')).toBeNull();
  });

  it('el sabado (hasta 5 horas) ya es medio dia: lo cubre entero, sea la manana o la tarde', () => {
    const sabado: Bloque[] = [{ inicio: '08:40', fin: '13:00' }];
    expect(diaCortoEsMedioDia(sabado)).toBe(true);
    expect(diaCortoEsMedioDia([{ inicio: '09:10', fin: '13:00' }])).toBe(true);
    expect(diaCortoEsMedioDia(OFICINA)).toBe(false);
    expect(diaCortoEsMedioDia([])).toBe(false);
    expect(ventanaMedioDia(sabado, 'manana')).toEqual({ desdeMin: 520, hastaMin: 780 });
    expect(ventanaMedioDia(sabado, 'tarde')).toEqual({ desdeMin: 520, hastaMin: 780 });
    // No queda nada que esperar: el reporte lo trata como dia con permiso, que vale 0,5 y no es falta.
    expect(eventosConPermiso(sabado, ventanaMedioDia(sabado, 'manana')!, REGLAS)).toEqual([]);
    const dia = calcularDia({ eventos: eventosDeBloques(sabado, REGLAS), laborable: true, feriado: false, permiso: true, marcas: [], reglas: REGLAS });
    const r = resumirPeriodo([{ ...dia, permiso: true, permisoDias: 0.5 }]);
    expect(r.faltas).toBe(0);
    expect(r.permisosDias).toBe(0.5);
  });

  it('los minutos que cubre son los del horario, sin el almuerzo', () => {
    expect(minutosCubiertos(OFICINA, ventanaDeHoras(OFICINA, '16:00', '18:30'))).toBe(150);
    expect(minutosCubiertos(OFICINA, ventanaDeHoras(OFICINA, '12:00', '15:00'))).toBe(120);
    expect(minutosCubiertos(OFICINA, ventanaDeHoras(OFICINA, '16:00', '19:30'))).toBe(150);
    expect(minutosCubiertos(OFICINA, ventanaDeHoras(OFICINA, '19:00', '20:00'))).toBe(0);
  });

  it('en un nocturno, las horas de la madrugada son del dia siguiente', () => {
    const noche: Bloque[] = [{ inicio: '22:00', fin: '06:00' }];
    expect(ventanaDeHoras(noche, '02:00', '04:00')).toEqual({ desdeMin: 1560, hastaMin: 1680 });
    expect(ventanaDeHoras(noche, '22:30', '23:30')).toEqual({ desdeMin: 1350, hastaMin: 1410 });
    expect(minutosCubiertos(noche, ventanaDeHoras(noche, '02:00', '04:00'))).toBe(120);
  });
});

describe('permiso por horas en el motor (ADR-096)', () => {
  it('al final del dia (16:00 a 18:30): salir a las 16:00 no es salir antes', () => {
    const dia = conHoras('16:00', '18:30', '08:40:00', '13:00:00', '14:00:00', '16:00:00');
    expect(dia.laborable).toBe(true);
    expect(dia.saleTempranoMin).toBe(0);
    expect(dia.horasEsperadas).toBeCloseTo(6.33, 2);
    expect(dia.horasTrabajadas).toBeCloseTo(6.33, 2);
    expect(dia.horasFaltantes).toBe(0);
    expect(dia.extrasHoras).toBe(0);
    expect(dia.extrasSalidaHoras).toBe(0);
    expect(dia.revisar).toBe(false);
  });

  it('al final del dia, irse antes de que empiece el permiso sigue contando', () => {
    const dia = conHoras('16:00', '18:30', '08:40:00', '13:00:00', '14:00:00', '15:30:00');
    expect(dia.saleTempranoMin).toBe(25);
  });

  it('quien tenia permiso y trabajo igual no hace horas extra', () => {
    const dia = conHoras('16:00', '18:30', '08:40:00', '13:00:00', '14:00:00', '18:30:00');
    expect(dia.extrasHoras).toBe(0);
    expect(dia.extrasSalidaHoras).toBe(0);
    // Y quedarse despues del horario entero si cuenta
    expect(
      conHoras('16:00', '18:30', '08:40:00', '13:00:00', '14:00:00', '19:30:00').extrasSalidaHoras,
    ).toBe(1);
  });

  it('al comienzo del dia (08:40 a 10:40): la entrada se espera a las 10:40', () => {
    const aTiempo = conHoras('08:40', '10:40', '10:44:00', '13:00:00', '14:00:00', '18:30:00');
    expect(aTiempo.retrasoMin).toBe(0);
    expect(aTiempo.revisar).toBe(false);
    expect(aTiempo.eventos.find((e) => e.rol === 'entrada_jornada')?.esperadoMin).toBe(640);
    const tarde = conHoras('08:40', '10:40', '10:50:00', '13:00:00', '14:00:00', '18:30:00');
    expect(tarde.retrasoMin).toBe(5);
  });

  it('en medio de un bloque (10:00 a 11:00) con marcas: no se confunden con el almuerzo', () => {
    const dia = conHoras(
      '10:00',
      '11:00',
      '08:40:00',
      '10:00:00',
      '11:05:00',
      '13:00:00',
      '14:00:00',
      '18:30:00',
    );
    const rol = (r: string) => dia.eventos.find((e) => e.rol === r)?.marcaHora;
    expect(rol('salida_permiso')).toBe('10:00:00');
    expect(rol('entrada_permiso')).toBe('11:05:00');
    expect(rol('salida_descanso')).toBe('13:00:00');
    expect(rol('entrada_descanso')).toBe('14:00:00');
    // volver 5 minutos tarde del permiso cuenta como volver tarde del almuerzo
    expect(dia.regresoTardeAlmuerzoMin).toBe(5);
    expect(dia.saleTempranoAlmuerzoMin).toBe(0);
    expect(dia.horasTrabajadas).toBeCloseTo(7.75, 2);
    expect(dia.horasEsperadas).toBeCloseTo(7.83, 2);
  });

  it('en medio de un bloque sin marcar la salida ni el regreso: esas horas no se cuentan como trabajadas', () => {
    const dia = conHoras('10:00', '11:00', '08:40:00', '13:00:00', '14:00:00', '18:30:00');
    expect(dia.eventos.find((e) => e.rol === 'salida_descanso')?.marcaHora).toBe('13:00:00');
    expect(dia.saleTempranoAlmuerzoMin).toBe(0);
    expect(dia.regresoTardeAlmuerzoMin).toBe(0);
    expect(dia.horasTrabajadas).toBeCloseTo(7.83, 2);
    expect(dia.extrasHoras).toBe(0);
  });

  it('pegado al almuerzo (12:00 a 15:00): sale a las 12:00 y vuelve a las 15:00', () => {
    const dia = conHoras('12:00', '15:00', '08:40:00', '12:00:00', '15:00:00', '18:30:00');
    expect(dia.saleTempranoAlmuerzoMin).toBe(0);
    expect(dia.regresoTardeAlmuerzoMin).toBe(0);
    expect(dia.horasEsperadas).toBeCloseTo(6.83, 2);
    expect(dia.horasTrabajadas).toBeCloseTo(6.83, 2);
  });

  it('si el permiso tapa todo el horario no queda nada que esperar', () => {
    expect(eventosConPermiso(OFICINA, ventanaDeHoras(OFICINA, '08:00', '19:00'), REGLAS)).toEqual(
      [],
    );
  });
});

describe('medio dia en el motor (ADR-096)', () => {
  it('por la manana: se espera la entrada de la tarde, sin atraso ni "para revisar"', () => {
    const dia = conMedioDia('manana', '14:02:00', '18:31:00');
    expect(dia.laborable).toBe(true);
    expect(dia.eventos.map((e) => e.rol)).toEqual(['entrada_jornada', 'salida_jornada']);
    expect(dia.retrasoMin).toBe(0);
    expect(dia.revisar).toBe(false);
    expect(dia.horasEsperadas).toBe(4.5);
    expect(dia.horasTrabajadas).toBeCloseTo(4.48, 2);
  });

  it('por la manana, quien vino igual a las 08:40 no hace que esa marca sea la entrada de la tarde', () => {
    const dia = conMedioDia('manana', '08:40:00', '13:00:00', '14:00:00', '18:30:00');
    expect(dia.eventos.find((e) => e.rol === 'entrada_jornada')?.marcaHora).not.toBe('08:40:00');
    expect(dia.extrasSalidaHoras).toBe(0);
  });

  it('por la manana, llegar tarde a la tarde es atraso', () => {
    expect(conMedioDia('manana', '14:20:00', '18:30:00').retrasoMin).toBe(15);
  });

  it('por la tarde: irse a las 13:00 no es salir antes', () => {
    const dia = conMedioDia('tarde', '08:41:00', '13:00:00');
    expect(dia.saleTempranoMin).toBe(0);
    expect(dia.retrasoMin).toBe(0);
    expect(dia.horasEsperadas).toBeCloseTo(4.33, 2);
    expect(dia.extrasSalidaHoras).toBe(0);
  });

  it('sin ninguna marca sigue siendo falta: la otra mitad se trabaja', () => {
    const dia = conMedioDia('tarde');
    const r = resumirPeriodo([{ ...dia, permisoDias: 0.5 }]);
    expect(r.faltas).toBe(1);
    expect(r.permisosDias).toBe(0.5);
  });
});

describe('resumen con permisos parciales (ADR-096)', () => {
  it('el medio dia suma 0,5 dias y el permiso por horas suma horas, no dias', () => {
    const entero = calcularDia({
      eventos: eventosDeBloques(OFICINA, REGLAS),
      laborable: true,
      feriado: false,
      permiso: true,
      marcas: [],
      reglas: REGLAS,
    });
    const horas = conHoras('16:00', '18:30', '08:40:00', '13:00:00', '14:00:00', '16:00:00');
    const medio = conMedioDia('manana', '14:00:00', '18:30:00');
    const r = resumirPeriodo([
      { ...entero, permiso: true },
      { ...medio, permisoDias: 0.5 },
      { ...horas, permisoDias: 0, permisoHoras: 2.5 },
    ]);
    expect(r.permisosDias).toBe(1.5);
    expect(r.permisosHoras).toBe(2.5);
    expect(r.faltas).toBe(0);
    expect(r.diasLaborables).toBe(2);
  });
});
