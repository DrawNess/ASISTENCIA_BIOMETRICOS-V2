/**
 * Regresion contra el motor V1 REAL (ADR-005).
 * El fixture fue generado ejecutando reporte.construir de BIOMETRICO-V1
 * sobre una DB sintetica con casos borde (tools/export-fixture).
 * Cuando exista la copia del asistencia.db de produccion, se agrega su
 * fixture al mismo directorio y corre por este mismo runner.
 */
import { describe, expect, it } from 'vitest';
import { calcularDia, eventosDeSlots } from './index';
import type { MarcaDia, ReglasDia, SlotsHorario } from './tipos';
import fixture from './__fixtures__/fixture-v1-sintetico.json';

interface HorarioRow {
  dia_semana: number;
  entrada: string | null;
  salida_almuerzo: string | null;
  entrada_almuerzo: string | null;
  salida: string | null;
  laborable: number | null;
  pin?: string;
}

function isoWeekday(fecha: string): number {
  const day = new Date(`${fecha}T00:00:00Z`).getUTCDay(); // 0=domingo
  return day === 0 ? 7 : day;
}

/** Merge V1 _merge_horario: campos no-nulos del override ganan. */
function slotsDelDia(pin: string, fecha: string): SlotsHorario {
  const iso = isoWeekday(fecha);
  const globales = fixture.config.horarios_globales as HorarioRow[];
  const overrides = fixture.horarios_empleado as HorarioRow[];
  const base = globales.find((h) => h.dia_semana === iso);
  const override = overrides.find((h) => h.pin === pin && h.dia_semana === iso);
  const pick = <K extends keyof HorarioRow>(campo: K): HorarioRow[K] | null =>
    override?.[campo] != null ? override[campo] : (base?.[campo] ?? null);
  return {
    entrada: (pick('entrada') as string | null) ?? null,
    salidaAlmuerzo: (pick('salida_almuerzo') as string | null) ?? null,
    entradaAlmuerzo: (pick('entrada_almuerzo') as string | null) ?? null,
    salida: (pick('salida') as string | null) ?? null,
    laborable: Boolean(pick('laborable')),
  };
}

function reglasDelDia(fecha: string): ReglasDia {
  const ajustes = fixture.config.ajustes as Record<string, string | number>;
  const especial = (
    fixture.config.tolerancias_especiales as Array<{
      desde: string;
      hasta: string;
      tolerancia_min: number;
    }>
  ).find((t) => t.desde <= fecha && fecha <= t.hasta);
  return {
    toleranciaEntradaMin: especial
      ? especial.tolerancia_min
      : Number(ajustes['tolerancia_min'] ?? 5),
    toleranciaAlmuerzoMin: Number(ajustes['tolerancia_almuerzo_min'] ?? 0),
    ventanaEntradaMin: Number(ajustes['ventana_entrada_min'] ?? 180),
    ventanaAlmuerzoMin: Number(ajustes['ventana_almuerzo_min'] ?? 90),
    ventanaSalidaMin: Number(ajustes['ventana_salida_min'] ?? 180),
    usarStatus: false, // compat V1: proximidad pura
  };
}

function marcasDelDia(pin: string, fecha: string): MarcaDia[] {
  return (fixture.marcaciones as Array<{ pin: string; punch_time: string }>)
    .filter((m) => m.pin === pin && m.punch_time.startsWith(fecha))
    .map((m) => ({ hora: m.punch_time.slice(11) }));
}

function asignadoDe(dia: ReturnType<typeof calcularDia>, rol: string): string | null {
  return dia.eventos.find((e) => e.rol === rol)?.marcaHora ?? null;
}

const norm = (v: unknown): string | null => (v === '' || v == null ? null : String(v));

describe('motor V2 reproduce al motor V1 (fixture sintetico)', () => {
  const empleados = fixture.esperado.empleados as Array<{
    pin: string;
    nombre: string;
    dias: Array<Record<string, unknown>>;
  }>;

  for (const emp of empleados) {
    describe(`${emp.pin} ${emp.nombre}`, () => {
      for (const esperado of emp.dias) {
        const fecha = esperado['fecha'] as string;
        it(`${fecha} (${esperado['dia_nombre']})`, () => {
          const slots = slotsDelDia(emp.pin, fecha);
          const reglas = reglasDelDia(fecha);
          const feriado = norm(esperado['feriado_nombre']) !== null;
          const dia = calcularDia({
            eventos: eventosDeSlots(slots, reglas),
            laborable: slots.laborable,
            feriado,
            marcas: marcasDelDia(emp.pin, fecha),
            reglas,
          });

          expect(dia.laborable, 'laborable').toBe(Boolean(esperado['laborable']));
          expect(dia.nMarcas, 'n_marcas').toBe(esperado['n_marcas']);
          expect(asignadoDe(dia, 'entrada_jornada'), 'entrada').toBe(norm(esperado['entrada']));
          expect(asignadoDe(dia, 'salida_descanso'), 'salida_almuerzo').toBe(
            norm(esperado['salida_almuerzo']),
          );
          expect(asignadoDe(dia, 'entrada_descanso'), 'entrada_almuerzo').toBe(
            norm(esperado['entrada_almuerzo']),
          );
          expect(asignadoDe(dia, 'salida_jornada'), 'salida').toBe(norm(esperado['salida']));
          expect(dia.retrasoMin, 'retraso').toBe(esperado['retraso_entrada_min']);
          expect(dia.saleTempranoMin, 'sale_temprano').toBe(esperado['sale_temprano_min']);
          expect(dia.saleTempranoAlmuerzoMin, 'sale_temprano_almuerzo').toBe(
            esperado['sale_temprano_almuerzo_min'],
          );
          expect(dia.regresoTardeAlmuerzoMin, 'regreso_tarde_almuerzo').toBe(
            esperado['regreso_tarde_almuerzo_min'],
          );
          expect(dia.horasTrabajadas, 'horas_trabajadas').toBeCloseTo(
            Number(esperado['horas_trabajadas']),
            2,
          );
          expect(dia.horasFaltantes, 'horas_faltantes').toBeCloseTo(
            Number(esperado['horas_faltantes']),
            2,
          );
        });
      }
    });
  }
});
