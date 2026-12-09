import { describe, expect, it } from 'vitest';
import { duracionFormal, hojaPermiso, horasFormal, recorridoPermiso, siguientePaso, type PermisoParaDocumento } from './permiso';

const ZONA = 'America/La_Paz';
const persona = (nombreCompleto: string) => ({ nombreCompleto, email: `${nombreCompleto.split(' ')[0]!.toLowerCase()}@gemmatex.com` });

/** Un permiso de dos dias recien pedido, con jefe y sin visto bueno. */
function base(cambios: Partial<PermisoParaDocumento> = {}): PermisoParaDocumento {
  return {
    id: 33,
    tipo: 'permiso',
    tipoPedido: 'permiso',
    estado: 'solicitado',
    etapaRechazo: null,
    rechazoMotivo: null,
    creado: '2026-11-10T13:05:00.000Z',
    fechaDesde: '2026-11-12T00:00:00.000Z',
    fechaHasta: '2026-11-13T00:00:00.000Z',
    medioDia: false,
    mitad: null,
    horaDesde: null,
    horaHasta: null,
    minutos: null,
    diasHabiles: 2,
    motivo: 'Trámite en el banco',
    vistoBueno: null,
    vistoBuenoVia: null,
    vistoBuenoPor: null,
    vistoBuenoEn: null,
    aprobadoJefePor: null,
    aprobadoJefeEn: null,
    confirmadoPor: null,
    confirmadoEn: null,
    aprobadoRrhhPor: null,
    aprobadoRrhhEn: null,
    hojaFirmada: null,
    solicitadoPor: persona('Ana Quispe'),
    empleado: { nombre: 'Ana Quispe', pin: '12', sucursal: { nombre: 'OFICINA_CENTRAL', codigo: 'LPZ' } },
    cadena: {
      area: { nombre: 'Comercial' },
      jefes: [persona('MARIA LOPEZ')],
      etapa: 'Jefe de Comercial',
      rrhh: [persona('Monica Ruiz')],
      vistoBueno: null,
    },
    correcciones: [],
    ...cambios,
  };
}

describe('siguientePaso', () => {
  it('recien pedido: dice a quien le toca, con su cargo', () => {
    expect(siguientePaso(base(), ZONA)).toEqual({ clave: 'jefe', texto: 'Espera la aprobación de Maria Lopez (Jefe de Comercial).', tuyo: false });
  });

  it('con visto bueno pendiente: primero la sede y despues el jefe', () => {
    const p = base({ vistoBueno: 'pendiente', cadena: { ...base().cadena, vistoBueno: { etapa: 'Encargado Operativo de Sucursal', personas: [persona('Luis Mamani')] } } });
    expect(siguientePaso(p, ZONA).texto).toBe(
      'Espera el visto bueno de Luis Mamani (Encargado Operativo de Sucursal). Después pasa a Maria Lopez (Jefe de Comercial).',
    );
  });

  it('sin jefe va directo a RR.HH.', () => {
    const p = base({ cadena: { ...base().cadena, jefes: [], etapa: null } });
    expect(siguientePaso(p, ZONA)).toMatchObject({ clave: 'rrhh', texto: 'Espera que RR.HH. (Monica Ruiz) la confirme.' });
  });

  it('confirmada y sin hoja: le toca a quien pidio, con quienes firman', () => {
    const p = base({
      estado: 'aprobado_jefe',
      aprobadoJefePor: persona('MARIA LOPEZ'),
      aprobadoJefeEn: '2026-11-10T15:00:00.000Z',
      confirmadoPor: persona('Monica Ruiz'),
      confirmadoEn: '2026-11-10T16:00:00.000Z',
    });
    expect(siguientePaso(p, ZONA)).toEqual({
      clave: 'hoja',
      texto: 'Te toca a ti: descarga la hoja, fírmala, hazla firmar por Maria Lopez y envía una foto clara o el PDF.',
      tuyo: true,
    });
  });

  it('rechazada: quien y por que', () => {
    const p = base({ estado: 'rechazado', etapaRechazo: 'jefe', aprobadoJefePor: persona('MARIA LOPEZ'), rechazoMotivo: 'Hay inventario' });
    expect(siguientePaso(p, ZONA).texto).toBe('La rechazó Maria Lopez: «Hay inventario» Si hace falta, haz una nueva.');
  });
});

describe('recorridoPermiso', () => {
  it('marca el escalon actual y deja pendientes los que siguen', () => {
    const r = recorridoPermiso(base());
    expect(r.map((h) => [h.clave, h.estado])).toEqual([
      ['enviada', 'hecho'],
      ['jefe', 'actual'],
      ['rrhh', 'pendiente'],
      ['hoja', 'pendiente'],
      ['registro', 'pendiente'],
    ]);
    expect(r[1]!.quien).toBe('Maria Lopez');
  });

  it('cancelada: termina ahi', () => {
    expect(recorridoPermiso(base({ estado: 'cancelado' })).map((h) => h.clave)).toEqual(['enviada', 'cancelado']);
  });

  it('eliminada por RR.HH.: quien, cuando y por que (2026-12-09)', () => {
    const p = base({
      estado: 'cancelado',
      eliminacion: { cuando: '2026-12-09T15:00:00.000Z', por: { nombreCompleto: 'MONICA RUIZ', email: 'm@x' }, razon: 'Entró el 01/09/2026' },
    });
    expect(recorridoPermiso(p).at(-1)).toEqual({
      clave: 'cancelado',
      titulo: 'Eliminada por RR.HH.',
      quien: 'Monica Ruiz',
      cuando: '2026-12-09T15:00:00.000Z',
      estado: 'cortado',
      detalle: 'Entró el 01/09/2026',
    });
    expect(siguientePaso(p, ZONA).texto).toBe('RR.HH. la eliminó: no cuenta.');
  });
});

describe('hojaPermiso', () => {
  it('arma la hoja con folio, duracion, cuadro y firmas en hora de La Paz', () => {
    const h = hojaPermiso(base({ tipo: 'permiso_goce' }), { zona: ZONA, ahora: new Date('2026-11-11T14:30:00.000Z'), saldo: 'No descuenta vacaciones' });
    expect(h.folio).toBe('000033');
    expect(h.fechaSolicitud).toBe('10/11/2026');
    expect(h.horaSolicitud).toBe('09:05');
    expect(h.duracion).toBe('2 (dos) días hábiles');
    expect(h.desde).toBe('Jueves 12/11/2026');
    expect(h.trabajador.sucursal).toBe('Oficina Central');
    expect(h.notaTipo).toBe('(calificado por RR.HH. al aprobar; solicitado como permiso)');
    expect(h.cuadro.map((f) => f.resultado)).toEqual(['Enviada', 'En revisión', 'Pendiente']);
    expect(h.firmas.map((f) => f.rol)).toEqual(['Solicitante', 'Jefe de Comercial', 'Recursos Humanos']);
    expect(h.firmas[1]!.fecha).toBe('Fecha: ____ / ____ / ________');
    expect(h.impreso).toBe('Impreso el 11/11/2026 a las 10:30');
  });

  it('por horas y medio dia', () => {
    expect(horasFormal(150)).toBe('2 (dos) horas y 30 (treinta) minutos');
    expect(duracionFormal(0.5)).toBe('Medio día');
    const h = hojaPermiso(base({ horaDesde: '16:00', horaHasta: '18:30', minutos: 150, fechaHasta: '2026-11-12T00:00:00.000Z' }), {
      zona: ZONA,
      ahora: new Date(),
      saldo: '',
    });
    expect(h.duracion).toBe('2 (dos) horas y 30 (treinta) minutos (de 16:00 a 18:30)');
    expect(h.desde).toBe('Jueves 12/11/2026, 16:00');
  });
});
