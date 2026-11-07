import { describe, expect, it } from 'vitest';
import {
  diaDiarioErp,
  SITIO_CELULAR,
  type DiaCalculadoDiario,
  type MarcaDelDia,
} from './erp-diario';

const reloj = (hora: string, extra: Partial<MarcaDelDia> = {}): MarcaDelDia => ({
  hora,
  sitio: 'LLOJETA',
  equipo: 'ALMACEN_CENTRAL',
  origen: 'biometrico',
  motivo: null,
  creadoPor: null,
  movil: null,
  ...extra,
});

const dia = (extra: Partial<DiaCalculadoDiario> = {}): DiaCalculadoDiario => ({
  fecha: '2026-11-03',
  turnoNombre: 'Turno oficina',
  laborable: true,
  feriadoNombre: null,
  permiso: false,
  permisoTipo: null,
  permisoParcial: null,
  asignaciones: [
    { rol: 'entrada_jornada', esperado: '08:40', marca: '08:43:10' },
    { rol: 'salida_descanso', esperado: '13:00', marca: '13:01:00' },
    { rol: 'entrada_descanso', esperado: '14:00', marca: '14:05:00' },
    { rol: 'salida_jornada', esperado: '18:30', marca: '18:32:00' },
  ],
  huerfanas: [],
  retrasoMin: 3,
  saleTempranoMin: 0,
  saleTempranoAlmuerzoMin: 0,
  regresoTardeAlmuerzoMin: 5,
  horasTrabajadas: 8.4166,
  horasEsperadas: 8.5,
  horasFaltantes: 0.0834,
  extrasHoras: 0,
  revisar: false,
  marcas: [reloj('08:43:10'), reloj('13:01:00'), reloj('14:05:00'), reloj('18:32:00')],
  ...extra,
});

describe('diaDiarioErp (contrato E8, ADR-107)', () => {
  it('un dia con sus cuatro marcas: cada una en su momento, con el horario y los numeros', () => {
    const d = diaDiarioErp('HR-EMP-00047', [dia()]);
    expect(d).toMatchObject({
      employee: 'HR-EMP-00047',
      attendance_date: '2026-11-03',
      working_day: true,
      compensation: false,
      leave_type: null,
      partial_leave: null,
      shift_name: 'Turno oficina',
      schedule_text: '08:40–13:00 / 14:00–18:30',
      marked_at: 'LLOJETA',
      check_in: '08:43:10',
      lunch_out: '13:01:00',
      lunch_in: '14:05:00',
      check_out: '18:32:00',
      other_marks: [],
      late_minutes: 3,
      lunch_late_minutes: 5,
      worked_hours: 8.42,
      missing_hours: 0.08,
      review: false,
    });
    expect(d.marks.map((m) => [m.time, m.role, m.expected])).toEqual([
      ['08:43:10', 'check_in', '08:40'],
      ['13:01:00', 'lunch_out', '13:00'],
      ['14:05:00', 'lunch_in', '14:00'],
      ['18:32:00', 'check_out', '18:30'],
    ]);
    expect(d.marks[0]).toMatchObject({
      site: 'LLOJETA',
      device: 'ALMACEN_CENTRAL',
      source: 'biometrico',
      verify: null,
      mobile_state: null,
    });
  });

  it('las marcas del celular llevan ubicacion, alertas y comentario; la rechazada se ve sin momento', () => {
    const movil = (
      hora: string,
      estado: 'aceptada' | 'rechazada',
      comentario: string,
    ): MarcaDelDia =>
      reloj(hora, {
        sitio: SITIO_CELULAR,
        equipo: 'samsung SM-A515F',
        origen: 'movil',
        movil: {
          estado,
          latitud: -16.5,
          longitud: -68.15,
          precisionM: 12.4,
          alertas: ['Ubicación simulada'],
          comentario,
          revisadoPor: 'Mónica Ruiz',
          revisadoEn: '2026-11-03 19:00:00',
          motivoRechazo: estado === 'rechazada' ? 'No estaba en el cliente' : null,
        },
      });
    const d = diaDiarioErp('HR-EMP-00053', [
      dia({
        asignaciones: [
          { rol: 'entrada_jornada', esperado: '08:40', marca: '08:50:00' },
          { rol: 'salida_jornada', esperado: '18:30', marca: null },
        ],
        huerfanas: [],
        revisar: true,
        marcas: [
          movil('08:50:00', 'aceptada', 'Visita a un cliente en la Zona Sur'),
          movil('12:00:00', 'rechazada', 'Almuerzo'),
        ],
      }),
    ]);
    expect(d.marked_at).toBe(SITIO_CELULAR);
    expect(d.check_in).toBe('08:50:00');
    expect(d.check_out).toBeNull();
    expect(d.other_marks).toEqual([]);
    expect(d.schedule_text).toBe('08:40–18:30');
    expect(d.marks[0]).toMatchObject({
      role: 'check_in',
      source: 'movil',
      mobile_state: 'aceptada',
      latitude: -16.5,
      accuracy_m: 12,
      alerts: ['Ubicación simulada'],
      comment: 'Visita a un cliente en la Zona Sur',
      reviewed_by: 'Mónica Ruiz',
    });
    expect(d.marks[1]).toMatchObject({
      role: null,
      mobile_state: 'rechazada',
      reject_reason: 'No estaba en el cliente',
    });
  });

  it('compensacion por horas: va con compensation y el tramo, sin licencia de dia entero', () => {
    const d = diaDiarioErp('HR-EMP-00047', [
      dia({
        permisoTipo: 'compensacion',
        permisoParcial: { desde: '16:30', hasta: '18:30', mitad: null },
      }),
    ]);
    expect(d).toMatchObject({
      compensation: true,
      leave_type: null,
      partial_leave: '16:30–18:30 · Compensación',
    });
  });

  it('permiso de dia entero y medio dia: el tipo como en las licencias del ERP', () => {
    const entero = diaDiarioErp('HR-EMP-00047', [
      dia({ permiso: true, permisoTipo: 'a_cuenta_vacacion', asignaciones: [], marcas: [] }),
    ]);
    expect(entero).toMatchObject({
      leave_type: 'Vacación',
      compensation: false,
      marked_at: null,
      schedule_text: null,
    });
    const medio = diaDiarioErp('HR-EMP-00047', [
      dia({
        permisoTipo: 'permiso_goce',
        permisoParcial: { desde: '14:00', hasta: '18:30', mitad: 'tarde' },
      }),
    ]);
    expect(medio.partial_leave).toBe('14:00–18:30 · Permiso con goce (medio día, tarde)');
    const compensado = diaDiarioErp('HR-EMP-00047', [
      dia({ permiso: true, permisoTipo: 'compensacion', asignaciones: [], marcas: [] }),
    ]);
    expect(compensado).toMatchObject({ compensation: true, leave_type: 'Permiso con goce' });
  });

  it('dos fichas de la misma persona: una sola fila, con las marcas de las dos', () => {
    const otra = dia({
      asignaciones: [{ rol: 'entrada_jornada', esperado: '08:00', marca: '07:58:00' }],
      marcas: [reloj('07:58:00', { sitio: 'SATELITE' })],
    });
    const d = diaDiarioErp('HR-EMP-00047', [otra, dia()]);
    expect(d.check_in).toBe('08:43:10');
    expect(d.other_marks).toEqual(['07:58:00']);
    expect(d.marks.map((m) => m.time)).toEqual([
      '07:58:00',
      '08:43:10',
      '13:01:00',
      '14:05:00',
      '18:32:00',
    ]);
    expect(d.marks[0]!.role).toBeNull();
    expect(d.marked_at).toBe('SATELITE');
  });
});
