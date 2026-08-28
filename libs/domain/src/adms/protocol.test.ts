import { describe, expect, it } from 'vitest';
import {
  buildHandshakeResponse,
  buildPushConfigResponse,
  buildRegistryResponse,
  cmdQueryAttlog,
  cmdQueryTabla,
  decodeZkTimeSecond,
  esPush3x,
  formatCommands,
  parseAttlog,
  parseDevicecmdAck,
  parseDevicecmdInfo,
  parseOperlogUsers,
  parseQuerydataTransactions,
  parseQuerydataUsers,
  parseRegistryBody,
  parseRtlog,
  timeZoneParam,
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
    // sin TimeZone el equipo usa la suya (M2F de fabrica en GMT-3 -> +1h)
    expect(r).toContain('TimeZone=-4');
  });

  it('timeZoneParam: horas enteras entre -12 y 12, minutos para medias horas', () => {
    expect(timeZoneParam(-240)).toBe('-4');
    expect(timeZoneParam(0)).toBe('0');
    expect(timeZoneParam(330)).toBe('330');
    expect(buildPushConfigResponse('X', 330)).toContain('TimeZone=330');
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

describe('parseDevicecmdInfo', () => {
  it('extrae la ficha del equipo del body que acompana al ACK de INFO', () => {
    const body =
      'ID=115&Return=0&CMD=INFO\n' +
      '~DeviceName=K40,FirmVer=Ver 8.0.4.2,FPVersion=10\n' +
      'UserCount=31\r\n';
    expect(parseDevicecmdInfo(body)).toEqual({
      DeviceName: 'K40',
      FirmVer: 'Ver 8.0.4.2',
      FPVersion: '10',
      UserCount: '31',
    });
  });

  it('un body de solo ACKs no produce info', () => {
    expect(parseDevicecmdInfo('ID=1&Return=0&CMD=DATA\nID=2&Return=-1&CMD=DATA\n')).toEqual({});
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

  it('decodeZkTimeSecond usa la codificacion ZK de acceso (meses de 31 dias)', () => {
    // time_second real capturado del SenseFace 2A (2026-08-26)
    expect(decodeZkTimeSecond(816664398)).toBe('2025-05-29 03:13:18');
    // ida y vuelta: (((26*12+7)*31+25)*86400)+9*3600+32*60+14
    expect(decodeZkTimeSecond(856603934)).toBe('2026-08-26 09:32:14');
  });

  it('parseQuerydataUsers saca pin y nombre de la linea real del SenseFace', () => {
    const body =
      'user uid=1\tcardno=3217281\tpin=1\tpassword=765885\tgroup=1\tstarttime=0\tendtime=0\tname=Alejandro.Larrea\tprivilege=14\tdisable=0\tverify=0\r\n' +
      'user uid=2\tcardno=\tpin=2\tpassword=\tgroup=1\tstarttime=0\tendtime=0\tname=\tprivilege=0\tdisable=0\tverify=0\r\n';
    expect(parseQuerydataUsers(body)).toEqual([
      expect.objectContaining({ pin: '1', name: 'Alejandro.Larrea' }),
      expect.objectContaining({ pin: '2', name: null }),
    ]);
  });

  it('parseQuerydataTransactions descarta pin=0 y mapea el resto a AttlogRecord', () => {
    const body =
      'transaction index=27\tcardno=0\tpin=0\tverified=200\tdoorid=1\teventtype=206\tinoutstate=2\ttime_second=816664398\r\n' +
      'transaction index=58\tcardno=0\tpin=4\tverified=1\tdoorid=1\teventtype=0\tinoutstate=0\ttime_second=856603934\r\n' +
      'basura sin formato\r\n';
    const { records, invalid } = parseQuerydataTransactions(body);
    expect(records).toEqual([
      expect.objectContaining({ pin: '4', time: '2026-08-26 09:32:14', status: 0, verify: 1 }),
    ]);
    expect(invalid).toEqual(['basura sin formato']);
  });

  it('cmdQueryTabla arma la consulta 3.x y esPush3x detecta el firmware', () => {
    expect(cmdQueryTabla('transaction')).toBe(
      'DATA QUERY tablename=transaction,fielddesc=*,filter=*',
    );
    expect(esPush3x({ PushVersion: 'Ver 3.1.0S-20241113' })).toBe(true);
    expect(esPush3x({ PushVersion: '3.1.2' })).toBe(true);
    // M2F PRO-UD: anuncia pushver=2.4.1 pero rechaza la sintaxis 3.x (-1004)
    expect(esPush3x({ PushVersion: '2.4.1' })).toBe(false);
    expect(esPush3x({})).toBe(false);
    expect(esPush3x(null)).toBe(false);
  });

  it('buildPushConfigResponse trae los parametros del intercambio 3.x', () => {
    const r = buildPushConfigResponse('NYU7252200456');
    expect(r).toContain('PushVersion=3.1.2');
    expect(r).toContain('TransTables=User Transaction');
    expect(r).toContain('Realtime=1');
    expect(r).toContain('SessionID=V2NYU7252200456');
  });
});
