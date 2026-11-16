import { describe, expect, it } from 'vitest';
import { LimiteDePedidos, esAlcanceLlave, leerCabeceraLlave, llaveSinEfecto, recortar } from './llave-app';

const CLAVE = 'asis_0123456789abcdef01234567';
const SECRETO = 'A'.repeat(20) + '-_' + 'b'.repeat(21);

describe('leerCabeceraLlave (ADR-118)', () => {
  it('lee token clave:secreto', () => {
    expect(leerCabeceraLlave(`token ${CLAVE}:${SECRETO}`)).toEqual({ clave: CLAVE, secreto: SECRETO });
    expect(leerCabeceraLlave(`Token ${CLAVE}:${SECRETO}`)).toEqual({ clave: CLAVE, secreto: SECRETO });
  });

  it('no acepta otro esquema ni una sesion', () => {
    expect(leerCabeceraLlave(`Bearer ${CLAVE}:${SECRETO}`)).toBeNull();
    expect(leerCabeceraLlave(`Basic ${CLAVE}:${SECRETO}`)).toBeNull();
    expect(leerCabeceraLlave(`${CLAVE}:${SECRETO}`)).toBeNull();
    expect(leerCabeceraLlave(undefined)).toBeNull();
    expect(leerCabeceraLlave(['token a:b'])).toBeNull();
  });

  it('no acepta una clave o un secreto con otra forma', () => {
    expect(leerCabeceraLlave(`token ${CLAVE}`)).toBeNull();
    expect(leerCabeceraLlave(`token ${CLAVE}:`)).toBeNull();
    expect(leerCabeceraLlave(`token ${CLAVE}:${SECRETO}x`)).toBeNull();
    expect(leerCabeceraLlave(`token ${CLAVE}:${SECRETO.slice(1)}`)).toBeNull();
    expect(leerCabeceraLlave(`token asis_XYZ:${SECRETO}`)).toBeNull();
    expect(leerCabeceraLlave(`token ${CLAVE.toUpperCase()}:${SECRETO}`)).toBeNull();
    expect(leerCabeceraLlave(`token ${CLAVE}:${SECRETO}:otro`)).toBeNull();
    expect(leerCabeceraLlave(`token  ${CLAVE}:${SECRETO}`)).toBeNull();
    expect(leerCabeceraLlave(`token ${CLAVE}:${SECRETO} `)).toBeNull();
    expect(leerCabeceraLlave(`token ${CLAVE}:${SECRETO}\n`)).toBeNull();
    expect(leerCabeceraLlave(`token ${CLAVE}:${'a'.repeat(400)}`)).toBeNull();
  });
});

describe('llaveSinEfecto', () => {
  const ahora = new Date('2026-11-16T12:00:00Z');
  it('vale si no esta revocada ni vencida', () => {
    expect(llaveSinEfecto({ revocada: null, expira: null }, ahora)).toBeNull();
    expect(llaveSinEfecto({ revocada: null, expira: new Date('2026-11-16T12:00:01Z') }, ahora)).toBeNull();
  });
  it('revocada o vencida no vale', () => {
    expect(llaveSinEfecto({ revocada: new Date('2026-11-01T00:00:00Z'), expira: null }, ahora)).toBe('revocada');
    expect(llaveSinEfecto({ revocada: null, expira: ahora }, ahora)).toBe('vencida');
    expect(llaveSinEfecto({ revocada: null, expira: new Date('2026-11-15T00:00:00Z') }, ahora)).toBe('vencida');
  });
});

describe('esAlcanceLlave', () => {
  it('solo los del catalogo', () => {
    expect(esAlcanceLlave('asistencia')).toBe(true);
    expect(esAlcanceLlave('permisos')).toBe(true);
    expect(esAlcanceLlave('todo')).toBe(false);
    expect(esAlcanceLlave('*')).toBe(false);
    expect(esAlcanceLlave(1)).toBe(false);
  });
});

describe('LimiteDePedidos', () => {
  it('deja pasar hasta el maximo y despues corta hasta que pasa la ventana', () => {
    const l = new LimiteDePedidos(3, 60_000);
    expect(l.pasar('a', 0)).toBe(true);
    expect(l.pasar('a', 1)).toBe(true);
    expect(l.pasar('a', 2)).toBe(true);
    expect(l.pasar('a', 3)).toBe(false);
    expect(l.segundosParaVolver('a', 30_000)).toBe(30);
    expect(l.pasar('b', 3)).toBe(true);
    expect(l.pasar('a', 60_000)).toBe(true);
    expect(l.segundosParaVolver('c', 0)).toBe(0);
  });
});

describe('recortar', () => {
  const forma = { id: true, empleado: { nombre: true, sucursal: { nombre: true } }, dias: { fecha: true } } as const;

  it('deja solo los campos de la forma, tambien adentro y en cada elemento de una lista', () => {
    const entrada = [
      {
        id: 1,
        salario: 5000,
        empleado: { nombre: 'Ana', ci: '123', sucursal: { nombre: 'Central', color: '#fff' } },
        dias: [{ fecha: '2026-11-16', nota: 'x' }],
      },
    ];
    expect(recortar(entrada, forma)).toEqual([
      { id: 1, empleado: { nombre: 'Ana', sucursal: { nombre: 'Central' } }, dias: [{ fecha: '2026-11-16' }] },
    ]);
  });

  it('no inventa campos que no vienen y respeta null y los textos', () => {
    expect(recortar({ id: 2, empleado: null }, forma)).toEqual({ id: 2, empleado: null });
    expect(recortar({ empleado: { nombre: 'Ana', sucursal: 'Central' } }, forma)).toEqual({
      empleado: { nombre: 'Ana', sucursal: 'Central' },
    });
    expect(recortar({ id: { a: 1 } }, forma)).toEqual({ id: { a: 1 } });
    expect(recortar(null, forma)).toBeNull();
  });
});
