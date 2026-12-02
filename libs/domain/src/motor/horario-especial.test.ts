import { describe, expect, it } from 'vitest';
import { horarioEspecialDelDia, revisarBloques, type HorarioEspecial } from './horario-especial';

const feria = (x: Partial<HorarioEspecial> = {}): HorarioEspecial => ({
  id: 1,
  desde: '2026-11-13',
  hasta: '2026-11-15',
  motivo: 'Feria',
  bloques: [{ inicio: '14:00', fin: '22:30' }],
  porDia: { '2026-11-13': [{ inicio: '10:30', fin: '23:30' }], '2026-11-15': [] },
  empleadoIds: [107, 112],
  ...x,
});

describe('horarios especiales (ADR-138)', () => {
  it('solo a esas personas y en esas fechas, con el horario de cada dia', () => {
    expect(horarioEspecialDelDia([feria()], '2026-11-14', 107)?.bloques).toEqual([{ inicio: '14:00', fin: '22:30' }]);
    expect(horarioEspecialDelDia([feria()], '2026-11-13', 112)?.bloques).toEqual([{ inicio: '10:30', fin: '23:30' }]);
    expect(horarioEspecialDelDia([feria()], '2026-11-15', 107)?.bloques).toEqual([]);
    expect(horarioEspecialDelDia([feria()], '2026-11-16', 107)).toBe(null);
    expect(horarioEspecialDelDia([feria()], '2026-11-14', 99)).toBe(null);
  });

  it('el que se puso despues gana', () => {
    const l = [feria({ id: 1 }), feria({ id: 2, bloques: [{ inicio: '15:00', fin: '23:00' }], porDia: {} })];
    expect(horarioEspecialDelDia(l, '2026-11-14', 107)?.especial.id).toBe(2);
  });

  it('revisa los tramos', () => {
    expect(revisarBloques([{ inicio: '14:00', fin: '22:30' }])).toBe(null);
    expect(revisarBloques([{ inicio: '10:00', fin: '13:00' }, { inicio: '14:00', fin: '23:00' }])).toBe(null);
    expect(revisarBloques([{ inicio: '22:00', fin: '14:00' }])).not.toBe(null);
    expect(revisarBloques([{ inicio: '10:00', fin: '13:00' }, { inicio: '12:00', fin: '23:00' }])).not.toBe(null);
  });
});
