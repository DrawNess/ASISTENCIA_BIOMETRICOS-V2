/**
 * Kardex de vacaciones gestion por gestion (ADR-060), como lo lleva RRHH en
 * papel: cada fila es un anio de trabajo (de la fecha de ingreso al dia
 * anterior al aniversario). Arranca con el saldo que trae, resta lo que se
 * gozo en ese anio y suma los dias que gana al cumplirlo; lo que queda pasa a
 * la fila siguiente. Los dias que gana al cumplir el anio los usa en la
 * gestion siguiente. La fila de la gestion en curso suma las duodecimas a la
 * fecha, asi el saldo final es el del kardex de RRHH.
 */
import type { AjusteVacacion, ConsumoVacacion, ResumenVacaciones } from './saldo';
import { diasDeConsumo, sumarDias } from './saldo';

/** Los ajustes que son dias gozados sin fecha (no un saldo ni una correccion). */
export const AJUSTES_GOZADOS = ['tomada_previa'];

export interface FilaLibro {
  numero: number;
  desde: string;
  /** Ultimo dia de la gestion (inclusive). */
  hasta: string;
  /** Anios de antiguedad al cumplir esta gestion. */
  antiguedad: number;
  enCurso: boolean;
  /** Dias que gana al cumplirla; en la gestion en curso, las duodecimas a la fecha. */
  generados: number;
  saldoAnterior: number;
  /** Ajustes de RRHH de esta gestion que no son dias gozados (saldo inicial, correcciones, pagados al retiro), con signo. */
  ajustes: number;
  totalDisponible: number;
  /** Dias gozados en esta gestion: los permisos por su fecha y los registrados sin fecha en ella. */
  gozados: number;
  saldo: number;
}

export interface LibroVacaciones {
  filas: FilaLibro[];
  /** A que gestion (numero de fila) va cada permiso y cada ajuste. */
  gestionDePermiso: Map<number, number>;
  gestionDeAjuste: Map<number, number>;
  /** Fecha de corte (hoy). */
  corte: string;
  /** El saldo al corte, con las duodecimas: es el ultimo saldo de la tabla. */
  saldo: number;
}

const r2 = (n: number) => Math.round(n * 100 + Number.EPSILON * Math.sign(n)) / 100;

export function libroVacaciones(
  resumen: ResumenVacaciones,
  consumos: ConsumoVacacion[],
  ajustes: AjusteVacacion[],
  hoy: string,
): LibroVacaciones {
  const vacio: LibroVacaciones = { filas: [], gestionDePermiso: new Map(), gestionDeAjuste: new Map(), corte: hoy, saldo: 0 };
  if (!resumen.fechaIngreso) return vacio;
  const gestiones = [...resumen.gestiones, ...(resumen.enCurso ? [resumen.enCurso] : [])];
  if (!gestiones.length) return vacio;

  // A que fila va una fecha: la gestion que la contiene; antes del ingreso, la
  // primera; despues de la gestion en curso (vacaciones ya aprobadas a futuro), la ultima.
  const filaDe = (fecha: string): number => {
    const g = gestiones.find((x) => fecha >= x.desde && fecha < x.hasta);
    if (g) return g.numero;
    return fecha < gestiones[0]!.desde ? gestiones[0]!.numero : gestiones[gestiones.length - 1]!.numero;
  };
  const ultima = gestiones[gestiones.length - 1]!.numero;
  const filaDeGestion = (n: number | null) => (n === null ? gestiones[0]!.numero : Math.min(Math.max(n, 1), ultima));

  const gozados = new Map<number, number>();
  const ajustesDe = new Map<number, number>();
  const gestionDePermiso = new Map<number, number>();
  const gestionDeAjuste = new Map<number, number>();
  const sumar = (m: Map<number, number>, k: number, v: number) => m.set(k, (m.get(k) ?? 0) + v);

  for (const c of consumos) {
    const n = filaDe(c.desde);
    gestionDePermiso.set(c.id, n);
    sumar(gozados, n, diasDeConsumo(c));
  }
  for (const a of ajustes) {
    const n = filaDeGestion(a.gestion);
    gestionDeAjuste.set(a.id, n);
    if (AJUSTES_GOZADOS.includes(a.tipo) && a.dias < 0) sumar(gozados, n, -a.dias);
    else sumar(ajustesDe, n, a.dias);
  }

  const filas: FilaLibro[] = [];
  let saldoAnterior = 0;
  for (const g of gestiones) {
    const enCurso = !g.cerrada;
    const generados = enCurso ? resumen.proporcionalEnCurso : g.ganados;
    const aj = r2(ajustesDe.get(g.numero) ?? 0);
    const totalDisponible = r2(saldoAnterior + generados + aj);
    const goz = r2(gozados.get(g.numero) ?? 0);
    const saldo = r2(totalDisponible - goz);
    filas.push({
      numero: g.numero,
      desde: g.desde,
      hasta: sumarDias(g.hasta, -1),
      antiguedad: g.antiguedad,
      enCurso,
      generados,
      saldoAnterior,
      ajustes: aj,
      totalDisponible,
      gozados: goz,
      saldo,
    });
    saldoAnterior = saldo;
  }
  return { filas, gestionDePermiso, gestionDeAjuste, corte: hoy, saldo: saldoAnterior };
}
