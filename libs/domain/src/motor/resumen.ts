import type { DiaCalculado } from './tipos';

const round2 = (x: number): number => Math.round((x + Number.EPSILON) * 100) / 100;

export interface ResumenPeriodo {
  diasLaborables: number;
  diasConMarca: number;
  faltas: number;
  /** Dias con permiso: el medio dia vale 0,5 y los permisos por horas no suman dias (ADR-096). */
  permisosDias: number;
  /** Horas de permisos por horas (ADR-096), las del horario que cubren. */
  permisosHoras: number;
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

/** Lo que un permiso aporta a un dia del resumen (ADR-096). */
export interface PermisoDelDia {
  /** El permiso cubre el dia entero: no laborable, no cuenta falta. */
  permiso?: boolean;
  /** Dias de permiso que suma el dia (1, o 0,5 el medio dia). Sin dato: 1 si `permiso`. */
  permisoDias?: number;
  /** Horas de un permiso por horas. */
  permisoHoras?: number;
}

/** Agregados del periodo (docs/04 § 6). Un dia con permiso NO cuenta falta, ni el de personal de confianza (ADR-116). */
export function resumirPeriodo(dias: Array<DiaCalculado & PermisoDelDia>): ResumenPeriodo {
  const r: ResumenPeriodo = {
    diasLaborables: 0,
    diasConMarca: 0,
    faltas: 0,
    permisosDias: 0,
    permisosHoras: 0,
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
    r.permisosDias += dia.permisoDias ?? (dia.permiso ? 1 : 0);
    r.permisosHoras += dia.permisoHoras ?? 0;
    if (dia.laborable) {
      r.diasLaborables += 1;
      if (entradaMarcada) r.diasConMarca += 1;
      else if (!dia.permiso && !dia.exento) r.faltas += 1;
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
  r.permisosHoras = round2(r.permisosHoras);
  r.horasFaltantes = round2(r.horasFaltantes);
  r.extrasLaborables = round2(r.extrasLaborables);
  r.extrasFestivos = round2(r.extrasFestivos);
  r.extrasFestivosPonderados = round2(r.extrasFestivosPonderados);
  return r;
}
