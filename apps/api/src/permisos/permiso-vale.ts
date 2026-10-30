import type { EstadoPermiso } from '@asistencia/db';

/**
 * Desde cuando un permiso vale en la asistencia, el calendario y "de permiso
 * hoy" (ADR-099): desde que lo aprueba el jefe. Despues RRHH lo registra con la
 * hoja firmada y ahi termina el flujo; el saldo de vacaciones, los descuentos de
 * la planilla y el ERP siguen mirando ese registro (estado 'aprobado').
 */
export const PERMISO_VALE: EstadoPermiso[] = ['aprobado_jefe', 'aprobado'];
