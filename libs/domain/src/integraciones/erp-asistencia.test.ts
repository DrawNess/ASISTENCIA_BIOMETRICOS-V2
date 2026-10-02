import { describe, expect, it } from 'vitest';
import { asistenciaDelDia, combinarDias, fueraDelErp, huellaAsistencia, type DiaParaErp } from './erp-asistencia';

const dia = (o: Partial<DiaParaErp>): DiaParaErp => ({
  fecha: '2026-09-22',
  laborable: true,
  feriado: false,
  permiso: false,
  nMarcas: 0,
  entrada: null,
  salida: null,
  marcas: [],
  horasTrabajadas: 0,
  retrasoMin: 0,
  saleTempranoMin: 0,
  ...o,
});

describe('asistenciaDelDia', () => {
  it('un día con marcas es Present, con la entrada, la salida y lo que calculó el motor', () => {
    expect(
      asistenciaDelDia(
        dia({
          nMarcas: 4,
          entrada: '08:12:00',
          salida: '18:31:05',
          marcas: ['08:12:00', '12:30:00', '14:02:00', '18:31:05'],
          horasTrabajadas: 8.816,
          retrasoMin: 7,
        }),
      ),
    ).toEqual({
      status: 'Present',
      in_time: '2026-09-22 08:12:00',
      out_time: '2026-09-22 18:31:05',
      working_hours: 8.82,
      late_entry: 1,
      early_exit: 0,
    });
  });

  it('laborable sin marcas es Absent; descanso o feriado sin marcas no va', () => {
    expect(asistenciaDelDia(dia({}))).toEqual({ status: 'Absent' });
    expect(asistenciaDelDia(dia({ laborable: false }))).toEqual({ status: 'Omitir', motivo: 'descanso' });
    expect(asistenciaDelDia(dia({ feriado: true }))).toEqual({ status: 'Omitir', motivo: 'feriado' });
  });

  it('con permiso aprobado no va: lo marca la licencia (fase 4)', () => {
    expect(asistenciaDelDia(dia({ permiso: true, nMarcas: 2, marcas: ['08:00:00', '12:00:00'] }))).toEqual({
      status: 'Omitir',
      motivo: 'permiso',
    });
  });

  it('trabajo en día libre o feriado es Present, sin retraso', () => {
    const a = asistenciaDelDia(dia({ laborable: false, nMarcas: 2, marcas: ['15:00:00', '09:00:00'], horasTrabajadas: 6, retrasoMin: 5 }));
    expect(a).toMatchObject({ status: 'Present', in_time: '2026-09-22 09:00:00', out_time: '2026-09-22 15:00:00', late_entry: 0 });
  });

  it('una sola marca: entrada sin salida', () => {
    expect(asistenciaDelDia(dia({ nMarcas: 1, marcas: ['08:05:00'] }))).toMatchObject({ in_time: '2026-09-22 08:05:00', out_time: null });
  });

  it('turno nocturno: la salida es del día siguiente', () => {
    expect(asistenciaDelDia(dia({ fecha: '2026-09-30', nMarcas: 2, entrada: '22:00:00', salida: '06:00:00', marcas: ['22:00:00', '06:00:00'] }))).toMatchObject({
      in_time: '2026-09-30 22:00:00',
      out_time: '2026-10-01 06:00:00',
    });
  });
});

describe('combinarDias (una persona con varias fichas)', () => {
  const presente = (entrada: string, salida: string, horas: number, tarde = 0) =>
    asistenciaDelDia(dia({ nMarcas: 2, entrada, salida, marcas: [entrada, salida], horasTrabajadas: horas, retrasoMin: tarde }));

  it('si trabajó en alguna, está presente aunque en la otra figure ausente', () => {
    expect(combinarDias([{ status: 'Absent' }, presente('08:00:00', '17:00:00', 8)])).toMatchObject({ status: 'Present', working_hours: 8 });
  });

  it('trabajó en las dos: la primera entrada, la última salida y la suma de horas', () => {
    expect(combinarDias([presente('14:00:00', '18:00:00', 4), presente('08:10:00', '12:00:00', 3.83, 10)])).toEqual({
      status: 'Present',
      in_time: '2026-09-22 08:10:00',
      out_time: '2026-09-22 18:00:00',
      working_hours: 7.83,
      late_entry: 1,
      early_exit: 0,
    });
  });

  it('un permiso en cualquiera de sus fichas cubre el día', () => {
    expect(combinarDias([presente('08:00:00', '17:00:00', 8), { status: 'Omitir', motivo: 'permiso' }])).toEqual({ status: 'Omitir', motivo: 'permiso' });
  });

  it('ausente si en alguna debía trabajar y no marcó en ninguna', () => {
    expect(combinarDias([{ status: 'Omitir', motivo: 'descanso' }, { status: 'Absent' }])).toEqual({ status: 'Absent' });
  });

  it('la huella cambia si cambia el día', () => {
    expect(huellaAsistencia(presente('08:00:00', '17:00:00', 8))).not.toBe(huellaAsistencia(presente('08:00:00', '17:05:00', 8)));
  });
});

describe('fueraDelErp', () => {
  const persona = { status: 'Active', date_of_joining: '2024-03-01', relieving_date: null };

  it('un dia normal va', () => {
    expect(fueraDelErp(persona, '2026-09-30')).toBeNull();
  });

  it('antes del ingreso no va', () => {
    expect(fueraDelErp(persona, '2024-02-29')).toBe('antes_del_ingreso');
  });

  it('a una persona Inactive o que no esta en el ERP no se le manda nada', () => {
    expect(fueraDelErp({ ...persona, status: 'Inactive' }, '2026-09-30')).toBe('inactivo_en_el_erp');
    expect(fueraDelErp(undefined, '2026-09-30')).toBe('inactivo_en_el_erp');
  });

  it('una baja (Left) recibe sus dias hasta la fecha de salida, no despues', () => {
    const baja = { ...persona, status: 'Left', relieving_date: '2026-09-15' };
    expect(fueraDelErp(baja, '2026-09-15')).toBeNull();
    expect(fueraDelErp(baja, '2026-09-16')).toBe('despues_de_la_baja');
  });
});
