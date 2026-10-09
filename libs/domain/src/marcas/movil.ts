/**
 * Marcas desde el celular, fuera de la oficina (ADR-066). La marca cuenta al
 * instante; estas alertas no la frenan: le dicen al jefe que la mire con
 * cuidado. Lo que una app no puede asegurar (una ubicacion inventada en un
 * celular que no avisa, la foto de una foto) lo cubre la revision del jefe.
 */

export type AlertaMarcaMovil =
  | 'precision_baja'
  | 'ubicacion_simulada'
  | 'ubicacion_vieja'
  | 'salto_imposible'
  | 'celular_compartido';

export const ALERTAS_MARCA_MOVIL: Record<AlertaMarcaMovil, string> = {
  precision_baja: 'Ubicación poco precisa',
  ubicacion_simulada: 'El celular avisó que la ubicación es simulada',
  ubicacion_vieja: 'La ubicación no es del momento de marcar',
  salto_imposible: 'Lejos de la marca anterior para el tiempo que pasó',
  celular_compartido: 'Otra persona marca desde el mismo celular',
};

export interface ReglasMarcaMovil {
  /** Mas de esto, en metros, es una ubicacion poco precisa. */
  precisionMaxM: number;
  /** Diferencia maxima entre la hora de la ubicacion y la de la marca, en segundos. */
  ubicacionMaxSeg: number;
  /** Velocidad que delata un salto imposible entre dos marcas, en km/h. */
  velocidadMaxKmh: number;
  /** Mas atras de esto no se compara con la marca anterior, en horas. */
  ventanaSaltoHoras: number;
  /** Entre dos marcas de la misma persona, al menos esto (evita el doble toque), en segundos. */
  separacionMinSeg: number;
}

export const REGLAS_MARCA_MOVIL: ReglasMarcaMovil = {
  precisionMaxM: 200,
  ubicacionMaxSeg: 120,
  velocidadMaxKmh: 150,
  ventanaSaltoHoras: 24,
  separacionMinSeg: 60,
};

/** Cuanto se guarda la foto de una marca, en dias. */
export const DIAS_FOTO_MARCA_MOVIL = 90;

export interface Punto {
  latitud: number;
  longitud: number;
}

/** Distancia entre dos puntos en metros (haversine). */
export function distanciaM(a: Punto, b: Punto): number {
  const R = 6_371_000;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b.latitud - a.latitud);
  const dLon = rad(b.longitud - a.longitud);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitud)) * Math.cos(rad(b.latitud)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface MarcaParaAlertas extends Punto {
  /** Hora del servidor. */
  hora: Date;
  precisionM: number;
  /** Hora en que el celular tomo la ubicacion. */
  ubicacionEn: Date;
  simulada?: boolean;
}

export interface MarcaAnterior extends Punto {
  hora: Date;
  precisionM: number;
}

/**
 * Las alertas de una marca. `anterior`: la ultima marca desde el celular de
 * la misma persona. `compartido`: el mismo celular tiene marcas de otra
 * persona.
 */
export function alertasMarcaMovil(
  m: MarcaParaAlertas,
  opciones: { anterior?: MarcaAnterior | null; compartido?: boolean } = {},
  reglas: ReglasMarcaMovil = REGLAS_MARCA_MOVIL,
): AlertaMarcaMovil[] {
  const alertas: AlertaMarcaMovil[] = [];
  if (m.simulada) alertas.push('ubicacion_simulada');
  if (m.precisionM > reglas.precisionMaxM) alertas.push('precision_baja');
  if (Math.abs(m.hora.getTime() - m.ubicacionEn.getTime()) > reglas.ubicacionMaxSeg * 1000)
    alertas.push('ubicacion_vieja');
  const a = opciones.anterior;
  if (a) {
    const horas = (m.hora.getTime() - a.hora.getTime()) / 3_600_000;
    if (horas > 0 && horas <= reglas.ventanaSaltoHoras) {
      // Se descuenta lo que pueden errar las dos ubicaciones: solo cuenta lo seguro.
      const km = Math.max(0, distanciaM(a, m) - a.precisionM - m.precisionM) / 1000;
      if (km / horas > reglas.velocidadMaxKmh) alertas.push('salto_imposible');
    }
  }
  if (opciones.compartido) alertas.push('celular_compartido');
  return alertas;
}

/**
 * Enlace a Google Maps para ver donde se marco. No necesita clave: en el
 * celular abre la app de Google Maps; en la computadora, la web.
 */
export function enlaceMapa(p: Punto): string {
  const lat = p.latitud.toFixed(6);
  const lon = p.longitud.toFixed(6);
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`;
}
