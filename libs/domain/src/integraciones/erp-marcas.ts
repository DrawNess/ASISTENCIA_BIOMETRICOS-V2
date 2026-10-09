/**
 * Las marcas de la app como registros del ERP (ADR-049).
 *
 * Cada marca va como un Employee Checkin de ERPNext, solo como registro:
 * `skip_auto_attendance` para que el ERP no calcule el dia (lo calcula
 * nuestro motor) y sin tipo entrada/salida, que la app no sabe de verdad (el
 * `status` del equipo es una pista). Aca esta como se escribe la hora y de
 * que equipo salio.
 */

/**
 * La hora de la marca como la guarda el ERP: 'YYYY-MM-DD HH:mm:ss' en la zona
 * de la empresa (el ERP guarda la hora sin zona, en la de su sitio).
 */
export function horaParaErp(instante: Date, zona: string): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: zona,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instante);
  const p = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((x) => x.type === tipo)?.value ?? '00';
  return `${p('year')}-${p('month')}-${p('day')} ${p('hour')}:${p('minute')}:${p('second')}`;
}

/**
 * Al reves: un instante a partir de la hora que guarda el ERP
 * ('YYYY-MM-DD HH:mm:ss[.ffffff]', sin zona, en la de la empresa).
 */
export function instanteDesdeErp(texto: string, zona: string): Date {
  const [d, h = '00:00:00'] = texto.trim().split(/[ T]/);
  const [a, m, dia] = d!.split('-').map(Number) as [number, number, number];
  const [hh, mm, ss] = h.split(':').map((x) => Math.floor(Number(x))) as [number, number, number];
  const supuesto = Date.UTC(a, m - 1, dia, hh, mm, ss || 0);
  // Cuanto se corre la zona en ese momento: la hora local de "supuesto" contra "supuesto".
  const local = horaParaErp(new Date(supuesto), zona);
  const comoUtc = Date.parse(`${local.replace(' ', 'T')}Z`);
  return new Date(supuesto - (comoUtc - supuesto));
}

export interface OrigenMarcaErp {
  /** Codigo de la sucursal del equipo (o de la persona, si la marca es manual). */
  sucursal: string;
  origen: 'biometrico' | 'manual' | 'api' | 'movil' | string;
  alias?: string | null;
  sn?: string | null;
}

/**
 * De donde salio la marca, para `device_id` del ERP: 'LPZ · Puerta principal',
 * 'LPZ · manual', 'LPZ · fuera de la oficina' (desde el celular, ADR-066).
 */
export function equipoParaErp(m: OrigenMarcaErp): string {
  const equipo =
    m.origen === 'biometrico' ? m.alias?.trim() || m.sn?.trim() || 'biometrico' : m.origen === 'movil' ? 'fuera de la oficina' : m.origen;
  return `${m.sucursal} · ${equipo}`.slice(0, 140);
}
