import { describe, expect, it } from 'vitest';
import { REQUISITOS_EXPEDIENTE, requisitosDelKardexErp, resumirRequisitos } from './erp-expediente';

describe('requisitos del expediente', () => {
  it('lee del kardex del ERP solo el estado de cada requisito', () => {
    const kardex = JSON.stringify({
      guarantor_name: 'Dato que no se lee',
      requirements: {
        'Fotocopia de CI': { state: 'Recibido', notes: 'nota que no se lee' },
        'Certificado médico': { state: 'Recibido' },
        'Libreta militar (si aplica)': { state: 'No aplica' },
      },
    });
    const r = requisitosDelKardexErp(kardex);
    expect(r.requisitos).toHaveLength(20);
    expect(r).toMatchObject({ recibidos: 2, noAplica: 1, pendientes: 17, total: 19 });
    expect(JSON.stringify(r)).not.toContain('nota que no se lee');
    expect(JSON.stringify(r)).not.toContain('Dato que no se lee');
  });

  it('sin kardex, o roto, todo pendiente', () => {
    expect(requisitosDelKardexErp('').pendientes).toBe(20);
    expect(requisitosDelKardexErp('{roto').pendientes).toBe(20);
    expect(requisitosDelKardexErp(null).pendientes).toBe(20);
  });

  it('un estado desconocido cuenta como pendiente', () => {
    expect(resumirRequisitos({ [REQUISITOS_EXPEDIENTE[0]]: 'Quizas' }).requisitos[0]!.estado).toBe('Pendiente');
  });
});
