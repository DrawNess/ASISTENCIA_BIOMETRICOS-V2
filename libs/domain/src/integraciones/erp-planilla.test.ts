import { describe, expect, it } from 'vitest';
import { otrosDatosErp, planillaDesdeErp } from './erp-planilla';

describe('planillaDesdeErp', () => {
  it('calcula como el ERP: base = básico + bono; cada aporte habilitado, al centavo', () => {
    const p = planillaDesdeErp({
      custom_gx_basic_salary: 5700,
      custom_gx_seniority_bonus: 285.5,
      custom_gx_labor_enabled: 1,
      custom_gx_labor_rate: 12.21,
      custom_gx_solidarity_enabled: 1,
      custom_gx_solidarity_rate: 0.5,
      custom_gx_health_enabled: 1,
      custom_gx_health_rate: 10,
    });
    expect(p.totalGanado).toBe(5985.5);
    expect(p.aportes.find((a) => a.clave === 'labor')).toMatchObject({ aplica: true, monto: 730.83 });
    expect(p.aportes.find((a) => a.clave === 'solidarity')).toMatchObject({ aplica: true, monto: 29.93 });
    expect(p.descuentosTrabajador).toBe(760.76);
    expect(p.aportesEmpleador).toBe(598.55);
    expect(p.liquidoReferencial).toBe(5224.74);
  });

  it('un aporte sin habilitar no suma, y guarda su porcentaje', () => {
    const p = planillaDesdeErp({ custom_gx_basic_salary: 3000, custom_gx_risk_rate: 1.71 });
    expect(p.aportes.find((a) => a.clave === 'risk')).toEqual({ clave: 'risk', nombre: 'Riesgos profesionales', de: 'empleador', porcentaje: 1.71, aplica: false, monto: 0 });
    expect(p.liquidoReferencial).toBe(3000);
  });

  it('sin porcentaje en el ERP usa el de ley', () => {
    expect(planillaDesdeErp({}).aportes.find((a) => a.clave === 'labor')!.porcentaje).toBe(12.21);
  });
});

describe('otrosDatosErp', () => {
  it('ordena lo demás de la ficha del ERP en palabras', () => {
    expect(
      otrosDatosErp({
        status: 'Active',
        custom_gx_area: 'LPZ-COM',
        custom_gx_main_warehouse: 'LA PAZ - GX',
        custom_gx_can_sell: 1,
        custom_gx_can_collect: 0,
        custom_gx_phone_2: ' 70011122 ',
        custom_gx_worker_pending: 1,
        custom_gx_worker_review: 'Falta CI',
      }),
    ).toEqual({
      estado: 'Activo',
      area: 'LPZ-COM',
      sucursalPrincipal: 'LA PAZ - GX',
      puedeVender: true,
      realizaCobranza: false,
      telefonos: ['70011122'],
      sip: null,
      fichaPendiente: true,
      observacionesDeCarga: 'Falta CI',
      notasKardex: null,
      baja: null,
    });
  });

  it('una baja con su motivo', () => {
    expect(otrosDatosErp({ status: 'Left', custom_gx_termination_reason: 'Renuncia', relieving_date: '2026-08-31' }).baja).toEqual({
      motivo: 'Renuncia',
      fecha: '2026-08-31',
      notas: null,
    });
  });
});

describe('el kardex del ERP', () => {
  it('es un JSON: se muestran solo sus observaciones', () => {
    const kardex = JSON.stringify({ guarantor_name: 'Rosa', history: { memos: [] }, notes: 'Buen desempeño' });
    expect(otrosDatosErp({ custom_gx_kardex: kardex }).notasKardex).toBe('Buen desempeño');
    expect(otrosDatosErp({ custom_gx_kardex: JSON.stringify({ notes: '' }) }).notasKardex).toBeNull();
    expect(otrosDatosErp({ custom_gx_kardex: 'texto viejo' }).notasKardex).toBe('texto viejo');
  });
});
