/** Config tipada desde env. Nada hardcodeado (doc 02 § 6). */
export const config = {
  port: Number.parseInt(process.env.API_PORT ?? '8080', 10),
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:4200',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  sessionTtlHours: Number.parseInt(process.env.SESSION_TTL_HOURS ?? '72', 10),
  logFormat: (process.env.LOG_FORMAT ?? 'json') as 'json' | 'pretty',
} as const;

export const SESSION_COOKIE = 'asistencia_sesion';
