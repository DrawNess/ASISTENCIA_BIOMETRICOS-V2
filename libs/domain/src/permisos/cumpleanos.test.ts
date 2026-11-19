import { describe, expect, it } from 'vitest';
import { cumpleanosDelAnio, frenoCumpleanos, ventanaCumpleanosPara, ventanaCumpleanosVigente, ventanaDelCumpleanos } from './cumpleanos';

describe('medio día de cumpleaños (ADR-128)', () => {
  it('la ventana va del lunes de la semana del cumpleaños a 30 días después', () => {
    // jueves 10/12/2026
    expect(ventanaDelCumpleanos('2026-12-10')).toEqual({ cumple: '2026-12-10', desde: '2026-12-07', hasta: '2027-01-09' });
    // un lunes: empieza ese mismo dia
    expect(ventanaDelCumpleanos('2026-11-16').desde).toBe('2026-11-16');
    // un domingo: el lunes de esa semana es 6 dias antes
    expect(ventanaDelCumpleanos('2026-11-22').desde).toBe('2026-11-16');
  });

  it('el 29/02 se cumple el 01/03 en los años no bisiestos', () => {
    expect(cumpleanosDelAnio('1992-02-29', 2027)).toBe('2027-03-01');
    expect(cumpleanosDelAnio('1992-02-29', 2028)).toBe('2028-02-29');
    expect(cumpleanosDelAnio('1990-07-04', 2027)).toBe('2027-07-04');
  });

  it('encuentra la ventana que cruza el año, de los dos lados', () => {
    // cumple el 20/12: la ventana llega a enero
    expect(ventanaCumpleanosPara('1985-12-20', '2027-01-15')?.cumple).toBe('2026-12-20');
    // cumple el 01/01/2027 (viernes): la ventana empieza el lunes 28/12/2026
    expect(ventanaCumpleanosPara('1990-01-01', '2026-12-29')?.cumple).toBe('2027-01-01');
    expect(ventanaCumpleanosPara('1990-07-04', '2026-11-19')).toBeNull();
  });

  it('la ventana vigente o la próxima', () => {
    expect(ventanaCumpleanosVigente('1990-07-04', '2026-11-19').cumple).toBe('2027-07-04');
    expect(ventanaCumpleanosVigente('1990-11-25', '2026-11-19').cumple).toBe('2026-11-25');
    expect(ventanaCumpleanosVigente('1990-11-25', '2026-12-26').cumple).toBe('2027-11-25');
  });

  it('frena fuera de la ventana, antes de que se abra, después de que se cierre y si ya lo pidió', () => {
    const base = { nacimiento: '1990-12-10', hoy: '2026-12-08', persona: true };
    expect(frenoCumpleanos({ ...base, fecha: '2026-12-15' })).toBeNull();
    // despues del cumpleanos, dentro de los 30 dias: vale
    expect(frenoCumpleanos({ ...base, fecha: '2027-01-08' })).toBeNull();
    expect(frenoCumpleanos({ ...base, fecha: '2027-01-11' })).toBe(
      'El medio día de cumpleaños se toma desde el lunes de la semana del cumpleaños hasta 30 días después: el de este cumpleaños va del lun 07/12 al sáb 09/01.',
    );
    expect(frenoCumpleanos({ ...base, hoy: '2026-11-19', fecha: '2026-11-20' })).toMatch(/: el próximo va del lun 07\/12 al sáb 09\/01\.$/);
    expect(frenoCumpleanos({ ...base, hoy: '2026-12-04', fecha: '2026-12-10' })).toBe('Tu medio día de cumpleaños se habilita el lun 07/12.');
    expect(frenoCumpleanos({ ...base, hoy: '2027-01-10', fecha: '2027-01-08' })).toBe('Tu medio día de cumpleaños valía hasta el sáb 09/01.');
    // RR.HH. que lo registra por la persona: la ventana de hoy no cuenta, la fecha si
    expect(frenoCumpleanos({ ...base, hoy: '2027-01-10', fecha: '2027-01-08', persona: false })).toBeNull();
    expect(frenoCumpleanos({ ...base, fecha: '2026-12-15', yaPedido: '2026-12-11' })).toBe('Ya pediste el medio día de este cumpleaños: el vie 11/12.');
    expect(frenoCumpleanos({ ...base, nacimiento: null, fecha: '2026-12-15' })).toMatch(/fecha de nacimiento/);
  });
});
