import { describe, expect, it } from 'vitest';
import { diasQueCuentaElErp, feriadosDelAnio, huellaLicencia, licenciaParaErp, mismosFeriados, nombreListaFeriados, tipoLicenciaErp } from './erp-permisos';

describe('tipoLicenciaErp', () => {
  it('cada tipo de permiso va a su tipo de licencia; a cuenta de vacación es vacación', () => {
    expect(tipoLicenciaErp('vacacion')).toBe('Vacación');
    expect(tipoLicenciaErp('a_cuenta_vacacion')).toBe('Vacación');
    expect(tipoLicenciaErp('permiso_goce')).toBe('Permiso con goce');
    expect(tipoLicenciaErp('permiso_sin_goce')).toBe('Permiso sin goce');
    expect(tipoLicenciaErp('licencia_medica')).toBe('Licencia médica');
    expect(tipoLicenciaErp('otro')).toBe('Otro permiso');
  });

  it('la compensación se paga normal: va como permiso con goce y lo dice en la descripción (ADR-107)', () => {
    expect(tipoLicenciaErp('compensacion')).toBe('Permiso con goce');
    const l = licenciaParaErp({ id: 7, tipo: 'compensacion', fechaDesde: '2026-11-10', fechaHasta: '2026-11-10', medioDia: true, motivo: 'Cierre de inventario', aprobado: '2026-11-07' });
    expect(l).toMatchObject({ leave_type: 'Permiso con goce', half_day: 1, half_day_date: '2026-11-10' });
    expect(l.description).toBe('Compensación: Cierre de inventario · Permiso 7 de la app de asistencia');
  });
});

describe('licenciaParaErp', () => {
  const p = { id: 7, tipo: 'permiso_goce', fechaDesde: '2026-10-14', fechaHasta: '2026-10-14', medioDia: true, motivo: ' Trámite ', aprobado: '2026-10-01' };

  it('medio día: half_day en la fecha del permiso', () => {
    expect(licenciaParaErp(p)).toEqual({
      leave_type: 'Permiso con goce',
      from_date: '2026-10-14',
      to_date: '2026-10-14',
      half_day: 1,
      half_day_date: '2026-10-14',
      posting_date: '2026-10-01',
      description: 'Trámite · Permiso 7 de la app de asistencia',
    });
  });

  it('la huella cambia con las fechas o el tipo, no con el motivo', () => {
    const a = licenciaParaErp(p);
    expect(huellaLicencia(licenciaParaErp({ ...p, motivo: 'Otro texto' }))).toBe(huellaLicencia(a));
    expect(huellaLicencia(licenciaParaErp({ ...p, fechaHasta: '2026-10-15' }))).not.toBe(huellaLicencia(a));
    expect(huellaLicencia(licenciaParaErp({ ...p, tipo: 'vacacion' }))).not.toBe(huellaLicencia(a));
  });

  it('el documento de una vacación registrada va en la descripción, sin cambiar la huella (ADR-060)', () => {
    const conDoc = licenciaParaErp({ ...p, documento: 'Comunicado de vacaciones colectivas: Comunicado 015/2025' });
    expect(conDoc.description).toBe('Trámite · Comunicado de vacaciones colectivas: Comunicado 015/2025 · Permiso 7 de la app de asistencia');
    expect(huellaLicencia(conDoc)).toBe(huellaLicencia(licenciaParaErp(p)));
    expect(licenciaParaErp({ ...p, documento: null }).description).toBe('Trámite · Permiso 7 de la app de asistencia');
  });
});

describe('feriadosDelAnio', () => {
  const feriados = [
    { fecha: '2026-01-01', nombre: 'Año Nuevo' },
    { fecha: '2026-01-04', nombre: 'Feriado en domingo' },
    { fecha: '2027-01-01', nombre: 'Año Nuevo' },
  ];

  it('lunes a sábado: los domingos más los feriados del año', () => {
    const f = feriadosDelAnio(2026, 'lunes_sabado', feriados);
    // Los 52 domingos de 2026 son días libres; uno de ellos es feriado y lleva su nombre.
    expect(f.filter((x) => x.weekly_off === 1)).toHaveLength(52);
    expect(f.filter((x) => x.description === 'Domingo')).toHaveLength(51);
    expect(f.find((x) => x.holiday_date === '2026-01-01')).toEqual({ holiday_date: '2026-01-01', description: 'Año Nuevo', weekly_off: 0 });
    expect(f.find((x) => x.holiday_date === '2026-01-04')).toEqual({ holiday_date: '2026-01-04', description: 'Feriado en domingo', weekly_off: 1 });
    expect(f.some((x) => x.holiday_date.startsWith('2027'))).toBe(false);
    expect(f.some((x) => x.description === 'Sábado')).toBe(false);
  });

  it('lunes a viernes: también los sábados', () => {
    expect(feriadosDelAnio(2026, 'lunes_viernes', []).filter((x) => x.description === 'Sábado')).toHaveLength(52);
  });

  it('ordenados por fecha y sin repetir', () => {
    const f = feriadosDelAnio(2026, 'lunes_viernes', feriados);
    expect(new Set(f.map((x) => x.holiday_date)).size).toBe(f.length);
    expect([...f].sort((a, b) => a.holiday_date.localeCompare(b.holiday_date))).toEqual(f);
  });

  it('nombre de la lista y comparación con la del ERP', () => {
    expect(nombreListaFeriados('lunes_sabado', 2026)).toBe('Lunes a sábado 2026');
    const f = feriadosDelAnio(2026, 'lunes_sabado', feriados);
    expect(mismosFeriados(f, f.map((x) => ({ ...x, description: `<p>${x.description}</p>` })))).toBe(true);
    expect(mismosFeriados(f, f.slice(1))).toBe(false);
  });
});

describe('diasQueCuentaElErp', () => {
  const feriados = [{ fecha: '2026-08-06', nombre: 'Día de la Patria' }];

  it('no cuenta días libres ni feriados', () => {
    // 2026-08-03 lunes a 2026-08-09 domingo, con el jueves 6 feriado
    expect(diasQueCuentaElErp('2026-08-03', '2026-08-09', 'lunes_sabado', feriados)).toBe(5);
    expect(diasQueCuentaElErp('2026-08-03', '2026-08-09', 'lunes_viernes', feriados)).toBe(4);
  });

  it('un permiso solo en domingo o feriado da 0: el permiso no va', () => {
    expect(diasQueCuentaElErp('2026-08-23', '2026-08-23', 'lunes_sabado', feriados)).toBe(0);
    expect(diasQueCuentaElErp('2026-08-06', '2026-08-06', 'lunes_sabado', feriados)).toBe(0);
  });
});
