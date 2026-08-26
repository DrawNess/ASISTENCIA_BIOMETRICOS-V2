import { describe, expect, it } from 'vitest';
import {
  buildHandshakeResponse,
  buildPushConfigResponse,
  buildRegistryResponse,
  cmdQueryAttlog,
  formatCommands,
  parseAttlog,
  parseDevicecmdAck,
  parseOperlogUsers,
  parseRegistryBody,
  parseRtlog,
} from './protocol';

describe('parseAttlog', () => {
  // Caso de referencia de PARA_V2_DESDE_CERO.md § 6
  it('parsea lineas pin/timestamp/status/verify separadas por TAB', () => {
    const body = '42\t2026-05-30 08:42:11\t0\t1\n7\t2026-05-30 08:50:00\t0\t1\n';
    const { records, invalid } = parseAttlog(body);
    expect(invalid).toEqual([]);
    expect(records).toEqual([
      expect.objectContaining({ pin: '42', time: '2026-05-30 08:42:11', status: 0, verify: 1 }),
      expect.objectContaining({ pin: '7', time: '2026-05-30 08:50:00', status: 0, verify: 1 }),
    ]);
  });

  it('tolera columnas extra, CRLF y lineas vacias', () => {
    const body = '5\t2026-08-16 09:00:00\t1\t2\textra\tcampos\r\n\r\n';
    const { records, invalid } = parseAttlog(body);
    expect(invalid).toEqual([]);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ pin: '5', status: 1, verify: 2 });
  });

  it('separa lineas malformadas sin romper el lote', () => {
    const body = 'basura sin tabs\n42\t2026-05-30 08:42:11\t0\t1\n9\tfecha-mala\t0\t1\n';
    const { records, invalid } = parseAttlog(body);
    expect(records).toHaveLength(1);
    expect(invalid).toHaveLength(2);
  });

  it('status/verify vacios quedan null', () => {
    const { records } = parseAttlog('3\t2026-01-05 18:30:00\n');
    expect(records[0]).toMatchObject({ status: null, verify: null });
  });
});

describe('parseOperlogUsers', () => {
  it('extrae PIN y Name de lineas USER', () => {
    const body =
      'OPLOG 1\t2026-05-30 08:00:00\t0\n' +
      'USER PIN=42\tName=Juan Perez\tPri=0\tPasswd=\tCard=\tGrp=1\n';
    const users = parseOperlogUsers(body);
    expect(users).toEqual([expect.objectContaining({ pin: '42', name: 'Juan Perez' })]);
  });

  it('usuario sin nombre queda name=null', () => {
    const users = parseOperlogUsers('USER PIN=7\tName=\tPri=0\n');
    expect(users).toEqual([expect.objectContaining({ pin: '7', name: null })]);
  });
});

describe('parseDevicecmdAck', () => {
  it('parsea ID, Return y CMD', () => {
    const acks = parseDevicecmdAck('ID=123&Return=0&CMD=DATA');
    expect(acks).toEqual([{ id: 123, returnCode: '0', cmd: 'DATA' }]);
  });

  it('multiples ACKs, uno por linea', () => {
    const acks = parseDevicecmdAck('ID=1&Return=0&CMD=DATA\nID=2&Return=-1&CMD=DATA\n');
    expect(acks).toHaveLength(2);
    expect(acks[1]).toMatchObject({ id: 2, returnCode: '-1' });
  });
});

describe('builders', () => {
  it('handshake responde el bloque GET OPTION con Realtime=1 y Stamp=9999', () => {
    const r = buildHandshakeResponse('SPK7250200016');
    expect(r).toContain('GET OPTION FROM: SPK7250200016');
    expect(r).toContain('Stamp=9999');
    expect(r).toContain('Realtime=1');
    expect(r).toContain('Delay=10');
  });

  it('formatCommands usa el id real como seq y termina en newline', () => {
    const out = formatCommands([{ id: 55, cmd: cmdQueryAttlog() }]);
    expect(out).toBe(
      'C:55:DATA QUERY ATTLOG StartTime=2015-01-01 00:00:00\tEndTime=2099-12-31 23:59:59\n',
    );
  });

  it('cmdQueryAttlog separa campos con TAB, no espacios (trampa 9.1 V1)', () => {
    expect(cmdQueryAttlog()).toContain('\tEndTime=');
  });
});

describe('PUSH 3.x (SenseFace/SpeedFace)', () => {
  it('parseRegistryBody separa por coma, tolera saltos de linea y quita ~', () => {
    const body = '~DeviceName=SenseFace 2A,FirmVer=1.0.9,PushVersion=3.1.2\nLockCount=0';
    expect(parseRegistryBody(body)).toEqual({
      DeviceName: 'SenseFace 2A',
      FirmVer: '1.0.9',
      PushVersion: '3.1.2',
      LockCount: '0',
    });
  });

  it('parseRegistryBody ignora fragmentos sin clave=valor', () => {
    expect(parseRegistryBody('sin igual,=huerfano,ok=1')).toEqual({ ok: '1' });
  });

  it('buildRegistryResponse da un RegistryCode estable de max 32 bytes', () => {
    const r = buildRegistryResponse('NYU7252200456');
    expect(r).toBe('RegistryCode=V2NYU7252200456');
    expect(r.replace('RegistryCode=', '').length).toBeLessThanOrEqual(32);
    expect(buildRegistryResponse('NYU7252200456')).toBe(r);
  });

  it('parseRtlog mapea la linea real del SenseFace 2A a AttlogRecord', () => {
    // Capturada en produccion el 2026-08-26 (push_ignorado preview)
    const body =
      'time=2026-08-26 09:32:14\tpin=4\tcardno=0\teventaddr=1\tevent=3\tinoutstatus=0\t' +
      'verifytype=1\tindex=58\tsitecode=0\tlinkid=0\tmaskflag=0\ttemperature=0\tconvtemperature=0\r\n';
    const { records, invalid } = parseRtlog(body);
    expect(invalid).toEqual([]);
    expect(records).toEqual([
      expect.objectContaining({ pin: '4', time: '2026-08-26 09:32:14', status: 0, verify: 1 }),
    ]);
  });

  it('parseRtlog descarta eventos de puerta (pin=0 o sin pin) sin marcarlos invalidos', () => {
    const body =
      'time=2026-08-26 09:34:42\tsensor=02\trelay=00\talarm=0100000000000000\tdoor=01\n' +
      'time=2026-08-26 09:35:00\tpin=0\tevent=5\n' +
      'sin-time=basura\n';
    const { records, invalid } = parseRtlog(body);
    expect(records).toEqual([]);
    expect(invalid).toEqual(['sin-time=basura']);
  });

  it('buildPushConfigResponse trae los parametros del intercambio 3.x', () => {
    const r = buildPushConfigResponse('NYU7252200456');
    expect(r).toContain('PushVersion=3.1.2');
    expect(r).toContain('TransTables=User Transaction');
    expect(r).toContain('Realtime=1');
    expect(r).toContain('SessionID=V2NYU7252200456');
  });
});
