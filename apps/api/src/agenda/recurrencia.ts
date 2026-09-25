import { BadRequestException } from '@nestjs/common';
import { RRule, rrulestr } from 'rrule';

/** Lo que elige el usuario en el formulario; la regla RFC 5545 se arma aca. */
export type Frecuencia = 'diaria' | 'semanal' | 'quincenal' | 'mensual' | 'mensual_dia_semana' | 'anual';

export interface Repetir {
  frecuencia: Frecuencia;
  /** Ultimo dia (YYYY-MM-DD), opcional: sin fecha se repite sin fin. */
  hasta?: string | null;
}

export interface Ocurrencia {
  /** Clave de la ocurrencia: la fecha UTC del inicio (YYYY-MM-DD). Es lo que guardan las excepciones. */
  fecha: string;
  inicia: Date;
  termina: Date;
}

const DIAS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
const NOMBRE_DIA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
const MAX_OCURRENCIAS = 500;

/**
 * Arma la regla a partir del inicio del evento. Los dias se toman del
 * instante de inicio (UTC), asi cada ocurrencia cae exactamente N semanas
 * o meses despues del primero.
 */
export function construirRegla(r: Repetir, inicia: Date): string {
  const partes: string[] = [];
  const dia = DIAS[inicia.getUTCDay()]!;
  const diaMes = inicia.getUTCDate();
  switch (r.frecuencia) {
    case 'diaria':
      partes.push('FREQ=DAILY');
      break;
    case 'semanal':
      partes.push('FREQ=WEEKLY', `BYDAY=${dia}`);
      break;
    case 'quincenal':
      partes.push('FREQ=WEEKLY', 'INTERVAL=2', `BYDAY=${dia}`);
      break;
    case 'mensual':
      partes.push('FREQ=MONTHLY', `BYMONTHDAY=${diaMes}`);
      break;
    case 'mensual_dia_semana': {
      // "el segundo martes"; del 29 en adelante, "el ultimo".
      const orden = diaMes > 28 ? -1 : Math.ceil(diaMes / 7);
      partes.push('FREQ=MONTHLY', `BYDAY=${orden}${dia}`);
      break;
    }
    case 'anual':
      partes.push('FREQ=YEARLY', `BYMONTH=${inicia.getUTCMonth() + 1}`, `BYMONTHDAY=${diaMes}`);
      break;
    default:
      throw new BadRequestException('Frecuencia de repeticion invalida');
  }
  if (r.hasta) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.hasta)) throw new BadRequestException('Fecha "hasta" invalida');
    if (r.hasta < inicia.toISOString().slice(0, 10)) {
      throw new BadRequestException('La repeticion termina antes de empezar');
    }
    partes.push(`UNTIL=${r.hasta.replace(/-/g, '')}T235959Z`);
  }
  return partes.join(';');
}

/** "Cada semana, los martes, hasta el 31/12/2027": para el detalle y el ICS. */
export function describir(regla: string, inicia: Date): string {
  const opciones = RRule.parseString(regla);
  const dia = NOMBRE_DIA[inicia.getUTCDay()]!;
  const diaMes = inicia.getUTCDate();
  let texto: string;
  const intervalo = opciones.interval ?? 1;
  switch (opciones.freq) {
    case RRule.DAILY:
      texto = intervalo > 1 ? `Cada ${intervalo} dias` : 'Todos los dias';
      break;
    case RRule.WEEKLY:
      texto = intervalo === 2 ? `Cada dos semanas, los ${dia}` : intervalo > 2 ? `Cada ${intervalo} semanas, los ${dia}` : `Cada semana, los ${dia}`;
      break;
    case RRule.MONTHLY: {
      const porDia = (opciones.byweekday as unknown[] | undefined)?.length;
      texto = porDia
        ? `Cada mes, el ${ordinal(diaMes)} ${dia}`
        : `Cada mes, el dia ${diaMes}`;
      break;
    }
    case RRule.YEARLY:
      texto = `Cada anio, el ${diaMes}/${String(inicia.getUTCMonth() + 1).padStart(2, '0')}`;
      break;
    default:
      texto = 'Se repite';
  }
  if (opciones.until) {
    const u = opciones.until;
    texto += `, hasta el ${String(u.getUTCDate()).padStart(2, '0')}/${String(u.getUTCMonth() + 1).padStart(2, '0')}/${u.getUTCFullYear()}`;
  }
  return texto;
}

function ordinal(diaMes: number): string {
  if (diaMes > 28) return 'ultimo';
  return ['primer', 'segundo', 'tercer', 'cuarto'][Math.ceil(diaMes / 7) - 1] ?? 'primer';
}

/**
 * Las ocurrencias de una serie que caen en el rango, con la misma duracion
 * que el evento base y sin las fechas marcadas como excepcion.
 */
export function ocurrencias(
  evento: { inicia: Date; termina: Date; recurrencia: string | null; excepciones: unknown },
  desde: Date,
  hasta: Date,
): Ocurrencia[] {
  if (!evento.recurrencia) return [];
  const regla = rrulestr(`DTSTART:${utc(evento.inicia)}\nRRULE:${evento.recurrencia}`);
  const duracion = evento.termina.getTime() - evento.inicia.getTime();
  const quitadas = new Set(
    (Array.isArray(evento.excepciones) ? evento.excepciones : [])
      .map((x) => (typeof x === 'string' ? x : (x as { fecha?: string })?.fecha))
      .filter((x): x is string => typeof x === 'string'),
  );
  // El rango se abre hacia atras por la duracion: una ocurrencia que empezo antes de "desde" y sigue, cuenta.
  const inicioBusqueda = new Date(desde.getTime() - duracion);
  return regla
    .between(inicioBusqueda, hasta, true)
    .slice(0, MAX_OCURRENCIAS)
    .map((d) => ({ fecha: d.toISOString().slice(0, 10), inicia: d, termina: new Date(d.getTime() + duracion) }))
    .filter((o) => !quitadas.has(o.fecha));
}

/** La ocurrencia de una fecha concreta (YYYY-MM-DD), si la serie cae ese dia. */
export function ocurrenciaDe(
  evento: { inicia: Date; termina: Date; recurrencia: string | null; excepciones: unknown },
  fecha: string,
): Ocurrencia | null {
  const dia = new Date(`${fecha}T00:00:00Z`);
  return ocurrencias(evento, dia, new Date(dia.getTime() + 86_400_000 - 1)).find((o) => o.fecha === fecha) ?? null;
}

export function utc(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}
