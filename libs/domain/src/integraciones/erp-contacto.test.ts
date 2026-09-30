import { describe, expect, it } from 'vitest';
import {
  contactoHaciaErp,
  diferenciasContacto,
  estadoCivilHaciaErp,
  faltanObligatoriosErp,
  mismoValorErp,
  telefonoValidoErp,
} from './erp-contacto';

// Datos inventados (ADR-048).
describe('contactoHaciaErp', () => {
  it('pasa cada dato de la ficha a su campo del ERP', () => {
    expect(
      contactoHaciaErp({
        telefono: '70012345',
        emailPersonal: 'Ana.Mamani@Correo.com ',
        direccion: 'Calle 1 #23\nZona Sur',
        estadoCivil: 'Casada',
        emergencia: { nombre: 'Rosa  Flores', parentesco: 'Madre', telefono: '+591 71234567' },
      }),
    ).toEqual({
      cell_number: '70012345',
      personal_email: 'ana.mamani@correo.com',
      current_address: 'Calle 1 #23\nZona Sur',
      marital_status: 'Married',
      person_to_be_contacted: 'Rosa Flores',
      relation: 'Madre',
      emergency_phone_number: '+591 71234567',
    });
  });

  it('no manda lo vacío: un dato borrado en la app no borra el del ERP', () => {
    expect(contactoHaciaErp({ telefono: '  ', emailPersonal: null, direccion: '', emergencia: null })).toEqual({});
  });

  it('se guarda en la app lo que el ERP no acepta', () => {
    const c = contactoHaciaErp({
      telefono: '70012345 / casa 2223344',
      emailPersonal: 'sin arroba',
      estadoCivil: 'Union libre',
      emergencia: { nombre: 'Rosa Flores', telefono: 'no tiene' },
    });
    expect(c).toEqual({ person_to_be_contacted: 'Rosa Flores' });
  });

  it('sin nombre de contacto de emergencia no manda su teléfono ni parentesco', () => {
    expect(contactoHaciaErp({ emergencia: { nombre: '', parentesco: 'Padre', telefono: '70000000' } })).toEqual({});
  });
});

describe('estadoCivilHaciaErp y telefonoValidoErp', () => {
  it('traduce el estado civil, con o sin tilde y en femenino', () => {
    expect(estadoCivilHaciaErp('Soltero')).toBe('Single');
    expect(estadoCivilHaciaErp('VIUDA')).toBe('Widowed');
    expect(estadoCivilHaciaErp('Divorciado')).toBe('Divorced');
    expect(estadoCivilHaciaErp('Union libre')).toBeNull();
    expect(estadoCivilHaciaErp(null)).toBeNull();
  });

  it('acepta los teléfonos que acepta el ERP', () => {
    expect(telefonoValidoErp('+591 (2) 222-3344')).toBe(true);
    expect(telefonoValidoErp('7001234x')).toBe(false);
    expect(telefonoValidoErp('123456789012345678901')).toBe(false);
  });
});

describe('diferenciasContacto', () => {
  it('solo lo que el ERP no tiene igual', () => {
    const app = { cell_number: '70012345', person_to_be_contacted: 'Rosa Flores', current_address: 'Calle 1' };
    const erp = { cell_number: '+591 700-12345', person_to_be_contacted: 'ROSA FLORES', current_address: 'Calle 2' };
    expect(diferenciasContacto(app, erp)).toEqual({ current_address: 'Calle 1' });
  });

  it('lo que el ERP tiene vacío va', () => {
    expect(diferenciasContacto({ personal_email: 'a@b.com' }, { personal_email: null })).toEqual({ personal_email: 'a@b.com' });
  });

  it('mismo dato escrito distinto: tildes, mayúsculas, espacios y código de país', () => {
    expect(mismoValorErp('current_address', 'Av. Perú  12', 'AV. PERU 12')).toBe(true);
    expect(mismoValorErp('emergency_phone_number', '71234567', '59171234567')).toBe(true);
    expect(mismoValorErp('cell_number', '71234567', '71234568')).toBe(false);
  });
});

describe('faltanObligatoriosErp', () => {
  it('dice qué le falta al empleado para que el ERP acepte cambios', () => {
    expect(faltanObligatoriosErp({ gender: null, date_of_birth: '1990-01-01', date_of_joining: '2020-01-01' })).toEqual(['género']);
    expect(faltanObligatoriosErp({ gender: 'Female', date_of_birth: null, date_of_joining: null })).toEqual([
      'fecha de nacimiento',
      'fecha de ingreso',
    ]);
    expect(faltanObligatoriosErp({ gender: 'Male', date_of_birth: '1990-01-01', date_of_joining: '2020-01-01' })).toEqual([]);
  });
});
