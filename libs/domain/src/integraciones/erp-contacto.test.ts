import { describe, expect, it } from 'vitest';
import { contactoHaciaErp, diferenciasContacto, mismoValorErp, telefonoValidoErp } from './erp-contacto';

// Datos inventados (ADR-048, ADR-055: solo teléfono y contacto de emergencia).
describe('contactoHaciaErp', () => {
  it('pasa el teléfono y el contacto de emergencia a sus campos del ERP', () => {
    expect(
      contactoHaciaErp({ telefono: '70012345', emergencia: { nombre: 'Rosa  Flores', parentesco: 'Madre', telefono: '+591 71234567' } }),
    ).toEqual({
      cell_number: '70012345',
      person_to_be_contacted: 'Rosa Flores',
      relation: 'Madre',
      emergency_phone_number: '+591 71234567',
    });
  });

  it('no manda lo vacío: un dato borrado en la app no borra el del ERP', () => {
    expect(contactoHaciaErp({ telefono: '  ', emergencia: null })).toEqual({});
  });

  it('un teléfono que el ERP no acepta se queda en la app', () => {
    expect(contactoHaciaErp({ telefono: '70012345 / casa 2223344', emergencia: { nombre: 'Rosa Flores', telefono: 'no tiene' } })).toEqual({
      person_to_be_contacted: 'Rosa Flores',
    });
  });

  it('sin nombre de contacto de emergencia no manda su teléfono ni parentesco', () => {
    expect(contactoHaciaErp({ emergencia: { nombre: '', parentesco: 'Padre', telefono: '70000000' } })).toEqual({});
  });

  it('acepta los teléfonos que acepta el ERP', () => {
    expect(telefonoValidoErp('+591 (2) 222-3344')).toBe(true);
    expect(telefonoValidoErp('7001234x')).toBe(false);
    expect(telefonoValidoErp('123456789012345678901')).toBe(false);
  });
});

describe('diferenciasContacto', () => {
  it('solo lo que el ERP no tiene igual', () => {
    const app = { cell_number: '70012345', person_to_be_contacted: 'Rosa Flores', relation: 'Madre' };
    const erp = { cell_number: '+591 700-12345', person_to_be_contacted: 'ROSA FLORES', relation: 'Tía' };
    expect(diferenciasContacto(app, erp)).toEqual({ relation: 'Madre' });
  });

  it('lo que el ERP tiene vacío va', () => {
    expect(diferenciasContacto({ cell_number: '70012345' }, { cell_number: null })).toEqual({ cell_number: '70012345' });
  });

  it('mismo dato escrito distinto: tildes, mayúsculas, espacios y código de país', () => {
    expect(mismoValorErp('person_to_be_contacted', 'José  Pérez', 'JOSE PEREZ')).toBe(true);
    expect(mismoValorErp('emergency_phone_number', '71234567', '59171234567')).toBe(true);
    expect(mismoValorErp('cell_number', '71234567', '71234568')).toBe(false);
  });
});
