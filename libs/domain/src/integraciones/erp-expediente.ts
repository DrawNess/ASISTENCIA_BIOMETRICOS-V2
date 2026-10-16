/**
 * Los requisitos documentales del expediente (ADR-055): de cada documento,
 * solo si se tiene o no. Los archivos no salen del ERP.
 *
 * Son los 20 del kardex del ERP (FORM_RRHH_007 de la app propia
 * `gemmatex_inventory`), con los mismos nombres. Con la integracion, el estado
 * se lee del ERP al momento; sin ella, RRHH lo marca en la app.
 */

export const REQUISITOS_EXPEDIENTE = [
  'Fotocopia de CI',
  'Formulario digital',
  'Croquis de vivienda',
  'Certificado de nacimiento',
  'Libreta militar (si aplica)',
  'Currículum firmado',
  'Título profesional o técnico (si aplica)',
  'Matrícula profesional (si aplica)',
  'Certificados de trabajo anteriores',
  'Referencias verificables',
  'Carta de recomendación',
  'Compromiso del trabajador',
  'CI del garante',
  'Compromiso del garante',
  'Firma del garante en RR.HH.',
  'Antecedentes policiales',
  'Antecedentes penales',
  'Certificado médico',
  'Licencia de conducir (si aplica)',
  'Contrato de trabajo / pasantía / servicio',
] as const;
export type RequisitoExpediente = (typeof REQUISITOS_EXPEDIENTE)[number];

export const ESTADOS_REQUISITO = ['Pendiente', 'Recibido', 'No aplica'] as const;
export type EstadoRequisito = (typeof ESTADOS_REQUISITO)[number];

export function esRequisito(x: unknown): x is RequisitoExpediente {
  return typeof x === 'string' && (REQUISITOS_EXPEDIENTE as readonly string[]).includes(x);
}

export function esEstadoRequisito(x: unknown): x is EstadoRequisito {
  return typeof x === 'string' && (ESTADOS_REQUISITO as readonly string[]).includes(x);
}

export interface RequisitosPersona {
  requisitos: Array<{ requisito: RequisitoExpediente; estado: EstadoRequisito }>;
  recibidos: number;
  pendientes: number;
  noAplica: number;
  /** Los que cuentan: todos menos los que no aplican. */
  total: number;
}

/** Los 20 requisitos con su estado; los que no tienen estado son "Pendiente". */
export function resumirRequisitos(estados: Partial<Record<string, string>>): RequisitosPersona {
  const requisitos = REQUISITOS_EXPEDIENTE.map((requisito) => {
    const e = estados[requisito];
    return { requisito, estado: esEstadoRequisito(e) ? e : ('Pendiente' as EstadoRequisito) };
  });
  const cuenta = (e: EstadoRequisito) => requisitos.filter((r) => r.estado === e).length;
  return {
    requisitos,
    recibidos: cuenta('Recibido'),
    pendientes: cuenta('Pendiente'),
    noAplica: cuenta('No aplica'),
    total: requisitos.length - cuenta('No aplica'),
  };
}

/**
 * Del kardex del ERP (`custom_gx_kardex`, un JSON) solo el estado de cada
 * requisito: ni notas, ni garante, ni historiales.
 */
export function requisitosDelKardexErp(kardex: unknown): RequisitosPersona {
  let j: unknown = kardex;
  if (typeof kardex === 'string') {
    try {
      j = kardex.trim() ? JSON.parse(kardex) : {};
    } catch {
      j = {};
    }
  }
  const req = (j && typeof j === 'object' ? (j as { requirements?: unknown }).requirements : null) ?? {};
  const estados: Record<string, string> = {};
  if (req && typeof req === 'object') {
    for (const [k, v] of Object.entries(req as Record<string, unknown>)) {
      const estado = v && typeof v === 'object' ? (v as { state?: unknown }).state : undefined;
      if (typeof estado === 'string') estados[k] = estado;
    }
  }
  return resumirRequisitos(estados);
}
