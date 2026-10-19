/** Config tipada desde env. Nada hardcodeado (doc 02 § 6). */
export const config = {
  port: Number.parseInt(process.env.API_PORT ?? '8080', 10),
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:4200',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  sessionTtlHours: Number.parseInt(process.env.SESSION_TTL_HOURS ?? '72', 10),
  /** La sesion de la app del celular (ADR-066): dias sin usarla hasta que pida la contrasena de nuevo. */
  sessionTtlMovilDias: Number.parseInt(process.env.SESSION_TTL_MOVIL_DIAS ?? '30', 10),
  /** Push con Firebase (ADR-077): ruta al JSON de la cuenta de servicio; vacio = push apagado. */
  firebaseCredenciales: (process.env.FIREBASE_CREDENCIALES ?? '').trim(),
  logFormat: (process.env.LOG_FORMAT ?? 'json') as 'json' | 'pretty',
  /**
   * ERPNext (ADR-047). La direccion y la clave van en el servidor, nunca en la
   * base ni en la pantalla. Sin ellas el modulo no se puede prender.
   */
  erp: {
    url: (process.env.ERP_URL ?? '').trim().replace(/\/+$/, ''),
    apiKey: (process.env.ERP_API_KEY ?? '').trim(),
    apiSecret: (process.env.ERP_API_SECRET ?? '').trim(),
    /** Compania por defecto; en la pantalla se puede cambiar. */
    compania: (process.env.ERP_COMPANIA ?? '').trim(),
  },
} as const;

export const SESSION_COOKIE = 'asistencia_sesion';
