import { describe, expect, it } from 'vitest';
import { alertasMarcaMovil, distanciaM, enlaceMapa } from './movil';

const plaza = { latitud: -16.4957, longitud: -68.1336 }; // Plaza Murillo, La Paz
const elAlto = { latitud: -16.5048, longitud: -68.1633 }; // unos 3,3 km

const marca = (extra: Partial<Parameters<typeof alertasMarcaMovil>[0]> = {}) => ({
  ...plaza,
  hora: new Date('2026-10-09T12:00:00Z'),
  ubicacionEn: new Date('2026-10-09T11:59:50Z'),
  precisionM: 15,
  ...extra,
});

describe('marcas desde el celular (ADR-066)', () => {
  it('la distancia entre dos puntos de La Paz', () => {
    const d = distanciaM(plaza, elAlto);
    expect(d).toBeGreaterThan(3200);
    expect(d).toBeLessThan(3400);
    expect(distanciaM(plaza, plaza)).toBe(0);
  });

  it('una marca normal no tiene alertas', () => {
    expect(alertasMarcaMovil(marca())).toEqual([]);
  });

  it('precisión mala, ubicación simulada y ubicación vieja', () => {
    expect(alertasMarcaMovil(marca({ precisionM: 350 }))).toEqual(['precision_baja']);
    expect(alertasMarcaMovil(marca({ simulada: true }))).toEqual(['ubicacion_simulada']);
    expect(alertasMarcaMovil(marca({ ubicacionEn: new Date('2026-10-09T11:55:00Z') }))).toEqual([
      'ubicacion_vieja',
    ]);
    // El reloj del celular adelantado tambien cuenta.
    expect(alertasMarcaMovil(marca({ ubicacionEn: new Date('2026-10-09T12:05:00Z') }))).toEqual([
      'ubicacion_vieja',
    ]);
  });

  it('salto imposible: 3 km en un minuto sí, en una hora no', () => {
    const anterior = { ...elAlto, precisionM: 10, hora: new Date('2026-10-09T11:59:00Z') };
    expect(alertasMarcaMovil(marca(), { anterior })).toEqual(['salto_imposible']);
    const hace1h = { ...anterior, hora: new Date('2026-10-09T11:00:00Z') };
    expect(alertasMarcaMovil(marca(), { anterior: hace1h })).toEqual([]);
  });

  it('el salto descuenta lo que pueden errar las dos ubicaciones', () => {
    // 3,3 km en 2 minutos, pero con 2 km de error en cada una: no se puede asegurar.
    const anterior = { ...elAlto, precisionM: 2000, hora: new Date('2026-10-09T11:58:00Z') };
    expect(alertasMarcaMovil(marca({ precisionM: 2000 }), { anterior })).toEqual([
      'precision_baja',
    ]);
  });

  it('marca anterior de otro día: no se compara', () => {
    const anterior = { ...elAlto, precisionM: 10, hora: new Date('2026-10-07T12:00:00Z') };
    expect(alertasMarcaMovil(marca(), { anterior })).toEqual([]);
  });

  it('celular compartido', () => {
    expect(alertasMarcaMovil(marca(), { compartido: true })).toEqual(['celular_compartido']);
  });

  it('el enlace al mapa', () => {
    expect(enlaceMapa(plaza)).toBe(
      'https://www.openstreetmap.org/?mlat=-16.495700&mlon=-68.133600#map=17/-16.495700/-68.133600',
    );
  });
});
