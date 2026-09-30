/**
 * Kardex del trabajador (ADR-054): lo que resume a una persona para tomar
 * decisiones. Aca, lo que se calcula sin base: antiguedad, indicadores de
 * asistencia, meses del periodo y vencimientos del legajo.
 */

export interface Antiguedad {
  anios: number;
  meses: number;
  dias: number;
  /** '3 años y 2 meses', '5 meses', '12 días' */
  texto: string;
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Antigüedad desde la fecha de ingreso ('YYYY-MM-DD') hasta hoy. null si no hay ingreso o es futuro. */
export function antiguedad(fechaIngreso: string | null | undefined, hoy: string): Antiguedad | null {
  if (!fechaIngreso || fechaIngreso > hoy) return null;
  const [y1, m1, d1] = fechaIngreso.split('-').map(Number) as [number, number, number];
  // El ingreso mas n meses, con el dia ajustado al fin de mes (31 de enero + 1 mes = 28 de febrero).
  const masMeses = (n: number) => {
    const y = y1 + Math.floor((m1 - 1 + n) / 12);
    const m = ((m1 - 1 + n) % 12) + 1;
    const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(d1, ultimo)).padStart(2, '0')}`;
  };
  let meses = 0;
  while (masMeses(meses + 1) <= hoy) meses++;
  const dias = Math.round((Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${masMeses(meses)}T00:00:00Z`)) / 86_400_000);
  const anios = Math.floor(meses / 12);
  meses %= 12;
  const partes = [anios ? plural(anios, 'año', 'años') : null, meses ? plural(meses, 'mes', 'meses') : null].filter(Boolean);
  const texto = partes.length ? partes.join(' y ') : plural(dias, 'día', 'días');
  return { anios, meses, dias, texto };
}

export interface IndicadoresAsistencia {
  /** Dias con marca sobre los que debia venir (sin contar permisos). null si no debia venir ninguno. */
  asistencia: number | null;
  /** Dias sin retraso sobre los dias que vino. */
  puntualidad: number | null;
}

const pct = (a: number, b: number) => Math.round((a / b) * 1000) / 10;

/** Con el resumen del periodo del motor (ResumenPeriodo). */
export function indicadoresAsistencia(r: { diasConMarca: number; faltas: number; retrasoCantidad: number }): IndicadoresAsistencia {
  const debia = r.diasConMarca + r.faltas;
  return {
    asistencia: debia ? pct(r.diasConMarca, debia) : null,
    puntualidad: r.diasConMarca ? pct(Math.max(0, r.diasConMarca - r.retrasoCantidad), r.diasConMarca) : null,
  };
}

/** Los meses de un periodo, cada uno con su primer y ultimo dia dentro del periodo. */
export function mesesDelPeriodo(desde: string, hasta: string): Array<{ mes: string; desde: string; hasta: string }> {
  const salida: Array<{ mes: string; desde: string; hasta: string }> = [];
  let [y, m] = desde.split('-').map(Number) as [number, number];
  while (`${y}-${String(m).padStart(2, '0')}` <= hasta.slice(0, 7)) {
    const mes = `${y}-${String(m).padStart(2, '0')}`;
    const ultimo = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    salida.push({ mes, desde: mes === desde.slice(0, 7) ? desde : `${mes}-01`, hasta: ultimo > hasta ? hasta : ultimo });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return salida;
}

/** Categorias del legajo digital. */
export const CATEGORIAS_LEGAJO = [
  { clave: 'contrato', nombre: 'Contrato' },
  { clave: 'carnet', nombre: 'Carnet de identidad' },
  { clave: 'curriculum', nombre: 'Hoja de vida' },
  { clave: 'titulo', nombre: 'Título o formación' },
  { clave: 'certificado', nombre: 'Certificado' },
  { clave: 'memorandum', nombre: 'Memorándum' },
  { clave: 'evaluacion', nombre: 'Evaluación' },
  { clave: 'baja', nombre: 'Baja o finiquito' },
  { clave: 'otro', nombre: 'Otro' },
] as const;
export type CategoriaLegajo = (typeof CATEGORIAS_LEGAJO)[number]['clave'];

export function esCategoriaLegajo(x: unknown): x is CategoriaLegajo {
  return typeof x === 'string' && CATEGORIAS_LEGAJO.some((c) => c.clave === x);
}

export type EstadoVencimiento = 'vencido' | 'por_vencer' | 'vigente';

/** Un documento que vence: vencido, por vencer (en los proximos `aviso` dias) o vigente. */
export function estadoVencimiento(vence: string | null | undefined, hoy: string, aviso = 30): EstadoVencimiento | null {
  if (!vence) return null;
  if (vence < hoy) return 'vencido';
  const limite = new Date(`${hoy}T00:00:00Z`);
  limite.setUTCDate(limite.getUTCDate() + aviso);
  return vence <= limite.toISOString().slice(0, 10) ? 'por_vencer' : 'vigente';
}
