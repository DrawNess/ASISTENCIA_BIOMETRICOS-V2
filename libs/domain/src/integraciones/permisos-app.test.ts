import { describe, expect, it } from 'vitest';
import { guardarSinLasDelErp, leerPermisosApp, mezclarPermisos, personasAUsuarios } from './permisos-app';

const ROLES = ['trabajador', 'jefe_area', 'rrhh', 'admin'];
const GOBERNADAS = new Set(['adelantos.pedir', 'marcas.fuera', 'reportes.ver']);

describe('leerPermisosApp', () => {
  it('null o ausente: el ERP no define los permisos', () => {
    expect(leerPermisosApp(undefined, ROLES)).toEqual({ ok: true, permisos: null });
    expect(leerPermisosApp(null, ROLES)).toEqual({ ok: true, permisos: null });
  });

  it('lee cambios por rol y por persona, con casillas de Frappe en 0 y 1', () => {
    const r = leerPermisosApp(
      { roles: { trabajador: { 'adelantos.pedir': false, 'marcas.fuera': 1 }, jefe_area: {} }, employees: { 'HR-EMP-00007': { 'marcas.fuera': 0 } } },
      ROLES,
    );
    expect(r).toEqual({
      ok: true,
      permisos: { roles: { trabajador: { 'adelantos.pedir': false, 'marcas.fuera': true } }, personas: { 'HR-EMP-00007': { 'marcas.fuera': false } } },
    });
  });

  it('un rol que la app no conoce se ignora; un objeto vacio = todo de fabrica', () => {
    expect(leerPermisosApp({ roles: { gerente: { 'adelantos.pedir': false } } }, ROLES)).toEqual({ ok: true, permisos: { roles: {}, personas: {} } });
    expect(leerPermisosApp({}, ROLES)).toEqual({ ok: true, permisos: { roles: {}, personas: {} } });
  });

  it('rechaza lo que no se puede interpretar', () => {
    expect(leerPermisosApp([], ROLES).ok).toBe(false);
    expect(leerPermisosApp({ roles: [] }, ROLES).ok).toBe(false);
    expect(leerPermisosApp({ roles: { rrhh: null } }, ROLES).ok).toBe(false);
    expect(leerPermisosApp({ roles: { rrhh: { 'reportes.ver': 'si' } } }, ROLES)).toMatchObject({ ok: false, error: expect.stringContaining('reportes.ver') });
    expect(leerPermisosApp({ employees: { 'HR-EMP-1': { 'marcas.fuera': 2 } } }, ROLES).ok).toBe(false);
  });
});

describe('mezclarPermisos', () => {
  const propios = {
    roles: { trabajador: { 'adelantos.pedir': false, 'auditoria.ver': true }, rrhh: { 'reportes.ver': false } },
    usuarios: { '7': { 'marcas.fuera': true, 'integraciones.gestionar': true } },
  };

  it('de las claves gobernadas vale solo lo del ERP; del resto, lo de la app', () => {
    const delErp = { roles: { trabajador: { 'marcas.fuera': true } }, usuarios: { '9': { 'adelantos.pedir': false } } };
    expect(mezclarPermisos(propios, delErp, GOBERNADAS)).toEqual({
      roles: { trabajador: { 'auditoria.ver': true, 'marcas.fuera': true } },
      usuarios: { '7': { 'integraciones.gestionar': true }, '9': { 'adelantos.pedir': false } },
    });
  });

  it('el ERP no puede tocar lo que no gobierna, aunque lo mande', () => {
    const delErp = { roles: { trabajador: { 'auditoria.ver': false, 'usuarios.gestionar': true } }, usuarios: { '7': { 'sueldos.ver': true } } };
    expect(mezclarPermisos(propios, delErp, GOBERNADAS)).toEqual({
      roles: { trabajador: { 'auditoria.ver': true } },
      usuarios: { '7': { 'integraciones.gestionar': true } },
    });
  });

  it('con el ERP sin cambios, lo gobernado vuelve a fabrica y lo propio queda', () => {
    expect(mezclarPermisos(propios, { roles: {}, usuarios: {} }, GOBERNADAS)).toEqual({
      roles: { trabajador: { 'auditoria.ver': true } },
      usuarios: { '7': { 'integraciones.gestionar': true } },
    });
  });

  it('no modifica lo que recibe', () => {
    const antes = JSON.stringify(propios);
    mezclarPermisos(propios, { roles: { rrhh: { 'reportes.ver': true } }, usuarios: {} }, GOBERNADAS);
    expect(JSON.stringify(propios)).toBe(antes);
  });
});

describe('guardarSinLasDelErp', () => {
  it('mientras rige el ERP, la pantalla de la app solo cambia lo que el ERP no gobierna', () => {
    const guardado = { roles: { trabajador: { 'adelantos.pedir': false } }, usuarios: { '7': { 'marcas.fuera': true } } };
    const entrada = { roles: { trabajador: { 'adelantos.pedir': true, 'auditoria.ver': true }, rrhh: { 'reportes.ver': false } }, usuarios: {} };
    expect(guardarSinLasDelErp(entrada, guardado, GOBERNADAS)).toEqual({
      roles: { trabajador: { 'auditoria.ver': true, 'adelantos.pedir': false } },
      usuarios: { '7': { 'marcas.fuera': true } },
    });
  });
});

describe('personasAUsuarios', () => {
  it('pasa el codigo del ERP a las cuentas de esa persona; sin cuenta, no entra', () => {
    const cuentas: Record<string, number[]> = { 'HR-EMP-00007': [7, 70], 'HR-EMP-00008': [] };
    const r = personasAUsuarios(
      { 'HR-EMP-00007': { 'marcas.fuera': true }, 'HR-EMP-00008': { 'marcas.fuera': true }, 'HR-EMP-00099': { 'adelantos.pedir': false } },
      (c) => cuentas[c] ?? [],
    );
    expect(r).toEqual({ '7': { 'marcas.fuera': true }, '70': { 'marcas.fuera': true } });
  });
});
