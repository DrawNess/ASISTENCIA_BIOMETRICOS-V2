import { describe, expect, it } from 'vitest';
import { CAMPOS_ERP_SENSIBLES, conValorEnErp, sePuedeQuitarDeLaApp } from './erp-sensibles';

describe('sePuedeQuitarDeLaApp', () => {
  it('se quita solo si el ERP ya tiene ese dato', () => {
    const enErp = conValorEnErp({
      gender: 'Female',
      custom_gx_basic_salary: 0,
      employee_number: '',
    });
    expect(sePuedeQuitarDeLaApp('genero', enErp)).toBe(true);
    expect(sePuedeQuitarDeLaApp('salarioBasico', enErp)).toBe(false);
    expect(sePuedeQuitarDeLaApp('ci', enErp)).toBe(false);
  });

  it('sin respuesta del ERP no se quita nada', () => {
    expect(sePuedeQuitarDeLaApp('genero', new Set())).toBe(false);
  });

  it('lo que no tiene campo en el ERP se queda en la app', () => {
    const todo = new Set(CAMPOS_ERP_SENSIBLES);
    expect(sePuedeQuitarDeLaApp('direccionMaps', todo)).toBe(false);
    expect(sePuedeQuitarDeLaApp('tipoContrato', todo)).toBe(false);
    expect(sePuedeQuitarDeLaApp('titularCuenta', todo)).toBe(false);
  });
});

describe('conValorEnErp', () => {
  it('cuenta solo campos sensibles con valor', () => {
    expect(
      [
        ...conValorEnErp({
          name: 'HR-EMP-1',
          gender: 'Male',
          bank_ac_no: null,
          custom_gx_basic_salary: 3200,
        }),
      ].sort(),
    ).toEqual(['custom_gx_basic_salary', 'gender']);
  });
});
