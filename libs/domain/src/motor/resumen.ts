import type { DiaCalculado } from './tipos';

const round2 = (x: number): number => Math.round((x + Number.EPSILON) * 100) / 100;

export interface ResumenPeriodo {
  diasLaborables: number;
  diasConMarca: number;
  faltas: number;
  permisosDias: number;
  horasTrabajadas: number;
  retrasoCantidad: number;
  retrasoMinutos: number;
  salidaTempranoCantidad: number;
  salidaTempranoMinutos: number;
  almuerzoExcesoMinutos: number;
  horasFaltantes: number;
  extrasLaborables: number;
  extrasFestivos: number;
  /** extras festivas ya multiplicadas por el recargo del feriado (para nomina) */
  extrasFestivosPonderados: number;
  diasRevisar: number;
}

/** Agregados del periodo (docs/04 § 6). Un dia con permiso NO cuenta falta. */
export function resumirPeriodo(dias: Array<DiaCalculado & { permiso?: boolean }>): ResumenPeriodo {
  const r: ResumenPeriodo = {
    diasLaborables: 0,
    diasConMarca: 0,
    faltas: 0,
    permisosDias: 0,
    horasTrabajadas: 0,
    retrasoCantidad: 0,
    retrasoMinutos: 0,
    salidaTempranoCantidad: 0,
    salidaTempranoMinutos: 0,
    almuerzoExcesoMinutos: 0,
    horasFaltantes: 0,
    extrasLaborables: 0,
    extrasFestivos: 0,
    extrasFestivosPonderados: 0,
    diasRevisar: 0,
  };

  for (const dia of dias) {
    const entradaMarcada = dia.eventos.some(
      (e) => e.rol === 'entrada_jornada' && e.marcaMin != null,
    );
    if (dia.permiso) r.permisosDias += 1;
    if (dia.laborable) {
      r.diasLaborables += 1;
      if (entradaMarcada) r.diasConMarca += 1;
      else if (!dia.permiso) r.faltas += 1;
      r.extrasLaborables += dia.extrasHoras;
    } else {
      r.extrasFestivos += dia.extrasHoras;
      r.extrasFestivosPonderados += dia.extrasHoras * dia.recargo;
    }
    r.horasTrabajadas += dia.horasTrabajadas;
    if (dia.retrasoMin > 0) r.retrasoCantidad += 1;
    r.retrasoMinutos += dia.retrasoMin;
    if (dia.saleTempranoMin > 0) r.salidaTempranoCantidad += 1;
    r.salidaTempranoMinutos += dia.saleTempranoMin;
    r.almuerzoExcesoMinutos += dia.saleTempranoAlmuerzoMin + dia.regresoTardeAlmuerzoMin;
    r.horasFaltantes += dia.horasFaltantes;
    if (dia.revisar) r.diasRevisar += 1;
  }

  r.horasTrabajadas = round2(r.horasTrabajadas);
  r.horasFaltantes = round2(r.horasFaltantes);
  r.extrasLaborables = round2(r.extrasLaborables);
  r.extrasFestivos = round2(r.extrasFestivos);
  r.extrasFestivosPonderados = round2(r.extrasFestivosPonderados);
  return r;
}
