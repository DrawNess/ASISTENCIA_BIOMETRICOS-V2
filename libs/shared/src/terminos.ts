/**
 * Términos de uso y aviso de privacidad (ADR-084). El texto vigente lo sirve la
 * API por secciones; la web y la app lo dibujan con sus propios estilos. La
 * persona lo acepta una sola vez por versión, en la web o en la app.
 */
export interface TerminosSeccion {
  titulo: string;
  parrafos?: string[];
  items?: string[];
  tabla?: { cabecera: string[]; filas: string[][] };
}

export interface TerminosTexto {
  /** La versión es la fecha del texto ("2026-10-22"); al cambiarla se vuelve a pedir la aceptación. */
  version: string;
  titulo: string;
  intro: string;
  secciones: TerminosSeccion[];
  responsable: string;
  contacto: string;
}

export interface TerminosAceptacionDto {
  version: string;
  /** Cuándo aceptó, en ISO. */
  aceptado: string;
  /** Desde dónde: la web o la app del celular. */
  cliente: 'web' | 'movil';
}

/** `GET /terminos`: el texto vigente y si la persona que pregunta ya lo aceptó. */
export interface TerminosRespuesta {
  texto: TerminosTexto;
  aceptacion: TerminosAceptacionDto | null;
  pendiente: boolean;
}

/** `GET /terminos/persona/:empleadoId`: lo que RR.HH. ve en la página de la persona. */
export interface TerminosDePersona {
  version: string;
  /** false si la persona no tiene cuenta de usuario todavía. */
  conCuenta: boolean;
  aceptacion: TerminosAceptacionDto | null;
  pendiente: boolean;
}
