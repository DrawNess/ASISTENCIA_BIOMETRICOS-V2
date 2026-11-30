import { describe, expect, it } from 'vitest';
import { calcularDia, conToleranciaDia, eventosDeBloques, resumirPeriodo, toleranciaDelDia, type ToleranciaDia } from './index';
import type { MarcaDia, ReglasDia } from './tipos';

const REGLAS: ReglasDia = {
  toleranciaEntradaMin: 5,
  toleranciaAlmuerzoMin: 0,
  ventanaEntradaMin: 180,
  ventanaAlmuerzoMin: 90,
  ventanaSalidaMin: 180,
  primeraMarcaEsEntrada: true,
  salidaTardia: true,
};
const SEMANA = eventosDeBloques(
  [
    { inicio: '08:40', fin: '13:00' },
    { inicio: '14:00', fin: '18:30' },
  ],
  REGLAS,
);
const m = (...horas: string[]): MarcaDia[] => horas.map((hora) => ({ hora: `${hora}:00` }));
const dia = (reglas: ReglasDia, marcas: MarcaDia[]) => calcularDia({ eventos: SEMANA, laborable: true, feriado: false, marcas, reglas });

const paro = (x: Partial<ToleranciaDia> = {}): ToleranciaDia => ({
  id: 1,
  desde: '2026-11-30',
  hasta: '2026-11-30',
  motivo: 'Paro de transporte',
  minutos: 30,
  sucursalIds: [],
  empleadoIds: [],
  ...x,
});

describe('tolerancia de un dia (ADR-134)', () => {
  it('solo rige en sus fechas', () => {
    expect(toleranciaDelDia([paro()], '2026-11-30', 7, 1)?.motivo).toBe('Paro de transporte');
    expect(toleranciaDelDia([paro()], '2026-12-01', 7, 1)).toBe(null);
    expect(toleranciaDelDia([paro({ hasta: '2026-12-02' })], '2026-12-01', 7, 1)).not.toBe(null);
  });

  it('a toda la empresa, a unas sucursales o a unas personas', () => {
    const lpz = paro({ sucursalIds: [1, 2], empleadoIds: [40] });
    expect(toleranciaDelDia([lpz], '2026-11-30', 7, 1)).not.toBe(null);
    expect(toleranciaDelDia([lpz], '2026-11-30', 7, 4)).toBe(null);
    expect(toleranciaDelDia([lpz], '2026-11-30', 40, 4)).not.toBe(null);
    expect(toleranciaDelDia([lpz], '2026-11-30', 7, null)).toBe(null);
  });

  it('con dos, gana la que da mas', () => {
    const l = [paro({ id: 1, minutos: 30 }), paro({ id: 2, minutos: null }), paro({ id: 3, minutos: 60 })];
    expect(toleranciaDelDia(l, '2026-11-30', 7, 1)?.id).toBe(2);
    expect(toleranciaDelDia(l.slice(0, 1).concat(l[2]!), '2026-11-30', 7, 1)?.id).toBe(3);
  });

  it('30 minutos: llegar 20 tarde no cuenta y 45 tarde cuenta 15', () => {
    const r = conToleranciaDia(REGLAS, paro());
    expect(dia(r, m('09:00', '13:00', '14:00', '18:30')).retrasoMin).toBe(0);
    expect(dia(r, m('09:25', '13:00', '14:00', '18:30')).retrasoMin).toBe(15);
    expect(dia(REGLAS, m('09:00', '13:00', '14:00', '18:30')).retrasoMin).toBe(15);
  });

  it('todo el dia: ni la entrada, ni el almuerzo, ni la salida', () => {
    const d = dia(conToleranciaDia(REGLAS, paro({ minutos: null })), m('10:30', '13:00', '15:10', '17:00'));
    expect(d.retrasoMin).toBe(0);
    expect(d.regresoTardeAlmuerzoMin).toBe(0);
    expect(d.saleTempranoMin).toBe(0);
  });

  it('faltar sigue siendo falta', () => {
    const d = dia(conToleranciaDia(REGLAS, paro({ minutos: null })), []);
    expect(resumirPeriodo([d]).faltas).toBe(1);
  });

  it('nunca baja la tolerancia de siempre', () => {
    expect(conToleranciaDia({ ...REGLAS, toleranciaEntradaMin: 45 }, paro()).toleranciaEntradaMin).toBe(45);
  });
});

describe('el medio dia con tolerancia de un dia (ADR-134)', async () => {
  const { sancionesDelMes } = await import('../planilla/sanciones');
  const base = { fecha: '2026-11-30', laborable: true, feriado: false, justificado: false, nMarcas: 4 };
  it('sin tolerancia del dia, 40 min tarde es medio dia', () => {
    expect(sancionesDelMes([{ ...base, retrasoMin: 35, tardeMin: 40 }]).inasistenciasMedioDia).toBe(1);
  });
  it('con 30 min, 40 tarde es atraso de 10 y 56 tarde es medio dia', () => {
    const a = sancionesDelMes([{ ...base, retrasoMin: 10, tardeMin: 40, toleranciaDiaMin: 30 }]);
    expect([a.inasistenciasMedioDia, a.minutosAtraso]).toEqual([0, 10]);
    expect(sancionesDelMes([{ ...base, retrasoMin: 26, tardeMin: 56, toleranciaDiaMin: 30 }]).inasistenciasMedioDia).toBe(1);
    expect(sancionesDelMes([{ ...base, retrasoMin: 25, tardeMin: 55, toleranciaDiaMin: 30 }]).inasistenciasMedioDia).toBe(0);
  });
  it('todo el dia: nunca medio dia; faltar sigue siendo un dia', () => {
    expect(sancionesDelMes([{ ...base, retrasoMin: 0, tardeMin: 150, toleranciaDiaMin: null }]).totalDias).toBe(0);
    expect(sancionesDelMes([{ ...base, nMarcas: 0, retrasoMin: 0, tardeMin: null, toleranciaDiaMin: null }]).inasistenciasDia).toBe(1);
  });
});
