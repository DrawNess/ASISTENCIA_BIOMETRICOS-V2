import { describe, expect, it } from 'vitest';
import {
  cargoDelCatalogo,
  estadoCivilDesdeErp,
  generoDesdeErp,
  nombrePropio,
  puntajeNombre,
  separarNombre,
  sugerirVinculos,
  tipoContratoDesdeErp,
} from './erp-personas';

// Nombres inventados con los mismos patrones de los datos reales (ADR-047).
const ERP = [
  { id: 'HR-EMP-00001', nombre: 'MARCO ANTONIO QUISPE ROJAS' },
  { id: 'HR-EMP-00002', nombre: 'ANA LUCIA MAMANI FLORES' },
  { id: 'HR-EMP-00003', nombre: 'RAUL MARCO QUISPE CHOQUE' },
  { id: 'HR-EMP-00004', nombre: 'IRMA QUISPE ROJAS' },
  { id: 'HR-EMP-00005', nombre: 'ISRRAEL YOAMONA CANAMARI' },
  { id: 'HR-EMP-00006', nombre: 'SOFIA VALDEZ DE GUTIERREZ' },
];

describe('puntajeNombre', () => {
  it('encuentra el nombre corto del biométrico en el nombre legal', () => {
    expect(puntajeNombre('Ana.Mamani', 'ANA LUCIA MAMANI FLORES')).toBe(1);
    expect(puntajeNombre('Ana Lucia', 'ANA LUCIA MAMANI FLORES')).toBe(1);
  });

  it('tolera un error de tipeo y los puntos dobles', () => {
    expect(puntajeNombre('Israel.Yohamona', 'ISRRAEL YOAMONA CANAMARI')).toBeGreaterThan(0.85);
    expect(puntajeNombre('Ana..mamani', 'ANA LUCIA MAMANI FLORES')).toBe(1);
  });

  it('entiende el nombre pegado, aunque haya un segundo nombre en el medio', () => {
    expect(puntajeNombre('Anamamani', 'ANA LUCIA MAMANI FLORES')).toBe(1);
  });

  it('da 0 si falta una palabra', () => {
    expect(puntajeNombre('Ana.Choque', 'ANA LUCIA MAMANI FLORES')).toBe(0);
    expect(puntajeNombre('', 'ANA LUCIA MAMANI FLORES')).toBe(0);
  });
});

describe('sugerirVinculos', () => {
  it('propone la única candidata', () => {
    const [s] = sugerirVinculos([{ empleadoId: 1, nombre: 'Ana.Mamani' }], ERP);
    expect(s).toMatchObject({ estado: 'unica', sugerido: 'HR-EMP-00002', porDescarte: false });
  });

  it('con dos candidatas, descarta la que otra ficha ya tomó', () => {
    const s = sugerirVinculos(
      [
        { empleadoId: 1, nombre: 'Raul.Quispe' }, // única: HR-EMP-00003
        { empleadoId: 2, nombre: 'Marco.Quispe' }, // empata 00001 y 00003
      ],
      ERP,
    );
    expect(s[1]).toMatchObject({ estado: 'unica', sugerido: 'HR-EMP-00001', porDescarte: true });
  });

  it('deja dudosa si el empate no se resuelve', () => {
    const [s] = sugerirVinculos([{ empleadoId: 1, nombre: 'Quispe.Rojas' }], ERP);
    expect(s?.estado).toBe('dudosa');
    expect(s?.candidatos.map((c) => c.id)).toEqual(['HR-EMP-00001', 'HR-EMP-00004']);
  });

  it('varias fichas de la misma persona van al mismo empleado', () => {
    const s = sugerirVinculos(
      [
        { empleadoId: 1, nombre: 'Ana.Mamani' },
        { empleadoId: 2, nombre: 'Ana Lucia' },
      ],
      ERP,
    );
    expect(s.map((x) => x.sugerido)).toEqual(['HR-EMP-00002', 'HR-EMP-00002']);
  });

  it('una ficha de prueba queda sin pareja', () => {
    const [s] = sugerirVinculos([{ empleadoId: 9, nombre: 'Admin' }], ERP);
    expect(s).toMatchObject({ estado: 'sin_pareja', sugerido: null });
  });
});

describe('separarNombre', () => {
  it('las dos últimas partes son los apellidos', () => {
    expect(separarNombre('MARCO ANTONIO QUISPE ROJAS')).toEqual({
      nombres: 'Marco Antonio',
      apellidoPaterno: 'Quispe',
      apellidoMaterno: 'Rojas',
    });
    expect(separarNombre('IRMA QUISPE ROJAS')).toEqual({
      nombres: 'Irma',
      apellidoPaterno: 'Quispe',
      apellidoMaterno: 'Rojas',
    });
  });

  it('las partículas van con el apellido que sigue', () => {
    expect(separarNombre('SOFIA VALDEZ DE GUTIERREZ')).toEqual({
      nombres: 'Sofia',
      apellidoPaterno: 'Valdez',
      apellidoMaterno: 'de Gutierrez',
    });
  });

  it('con una o dos partes no inventa apellidos', () => {
    expect(separarNombre('IRMA')).toEqual({ nombres: 'Irma', apellidoPaterno: null, apellidoMaterno: null });
    expect(separarNombre('IRMA ROJAS')).toEqual({ nombres: 'Irma', apellidoPaterno: 'Rojas', apellidoMaterno: null });
    expect(separarNombre('  ')).toEqual({ nombres: null, apellidoPaterno: null, apellidoMaterno: null });
  });

  it('respeta las tildes y la ñ', () => {
    expect(nombrePropio('VICTOR IBAÑEZ ÁLVAREZ')).toBe('Victor Ibañez Álvarez');
  });
});

describe('valores del ERP', () => {
  it('traduce género, estado civil y contrato', () => {
    expect(generoDesdeErp('Male')).toBe('masculino');
    expect(generoDesdeErp('Female')).toBe('femenino');
    expect(generoDesdeErp('Genderqueer')).toBe('otro');
    expect(generoDesdeErp('')).toBeNull();
    expect(estadoCivilDesdeErp('Married')).toBe('Casado');
    expect(estadoCivilDesdeErp('Otra cosa')).toBeNull();
    expect(tipoContratoDesdeErp('Full-time')).toBe('Indefinido');
    expect(tipoContratoDesdeErp('Commission')).toBeNull();
  });
});

describe('cargoDelCatalogo', () => {
  const catalogo = ['Líder de Transformación Organizacional', 'Contador Interno', 'Jefe de Administración y Finanzas'];

  it('encuentra el cargo del ERP sin importar mayúsculas, tildes ni espacios', () => {
    expect(cargoDelCatalogo('LIDER DE TRANSFORMACION ORGANIZACIONAL', catalogo)).toBe('Líder de Transformación Organizacional');
    expect(cargoDelCatalogo('  contador   interno ', catalogo)).toBe('Contador Interno');
  });

  it('null si el catálogo no lo tiene o el ERP no tiene cargo', () => {
    expect(cargoDelCatalogo('Contador General', catalogo)).toBeNull();
    expect(cargoDelCatalogo('', catalogo)).toBeNull();
    expect(cargoDelCatalogo(null, catalogo)).toBeNull();
  });
});
