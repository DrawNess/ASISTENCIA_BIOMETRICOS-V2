/**
 * Parsers y builders del protocolo ADMS de ZKTeco.
 * Funciones PURAS: sin IO, sin dependencias (doc 02 § 2).
 * Formato documentado en BIOMETRICO-V1/docs/PROTOCOLO_ADMS_ZK.md.
 */

export interface AttlogRecord {
  pin: string;
  /** 'YYYY-MM-DD HH:MM:SS' hora local del equipo */
  time: string;
  /** 0=entrada / 1=salida (pista, no verdad) */
  status: number | null;
  /** metodo de verificacion (huella/cara/tarjeta) */
  verify: number | null;
  raw: string;
}

const TIME_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

function toIntOrNull(v: string | undefined): number | null {
  if (v === undefined || v === '') return null;
  const n = Number.parseInt(v, 10);
  return Number.isNaN(n) ? null : n;
}

/**
 * Body de POST /iclock/cdata?table=ATTLOG:
 * una marca por linea, campos separados por TAB: pin, timestamp, status, verify[, ...]
 * Lineas vacias o malformadas se ignoran (el caller decide si loguearlas via `invalid`).
 */
export function parseAttlog(body: string): { records: AttlogRecord[]; invalid: string[] } {
  const records: AttlogRecord[] = [];
  const invalid: string[] = [];
  for (const line of body.split('\n')) {
    const raw = line.replace(/\r$/, '');
    if (raw.trim() === '') continue;
    const parts = raw.split('\t');
    const pin = parts[0]?.trim();
    const time = parts[1]?.trim();
    if (!pin || !time || !TIME_RE.test(time)) {
      invalid.push(raw);
      continue;
    }
    records.push({
      pin,
      time,
      status: toIntOrNull(parts[2]?.trim()),
      verify: toIntOrNull(parts[3]?.trim()),
      raw,
    });
  }
  return { records, invalid };
}

export interface OperlogUser {
  pin: string;
  name: string | null;
  raw: string;
}

/**
 * Body de POST /iclock/cdata?table=OPERLOG: lineas mixtas.
 * Las que empiezan con 'USER ' traen campos 'PIN=x<TAB>Name=y<TAB>...'.
 * Devuelve solo los usuarios (el resto del OPERLOG se ignora en V2 fase 1).
 */
export function parseOperlogUsers(body: string): OperlogUser[] {
  const users: OperlogUser[] = [];
  for (const line of body.split('\n')) {
    const raw = line.replace(/\r$/, '');
    if (!raw.startsWith('USER ')) continue;
    const fields = new Map<string, string>();
    for (const part of raw.slice('USER '.length).split('\t')) {
      const eq = part.indexOf('=');
      if (eq > 0) fields.set(part.slice(0, eq).trim(), part.slice(eq + 1));
    }
    const pin = fields.get('PIN')?.trim();
    if (!pin) continue;
    const name = fields.get('Name')?.trim();
    users.push({ pin, name: name && name !== '' ? name : null, raw });
  }
  return users;
}

export interface DevicecmdAck {
  /** CmdId que entregamos en /getrequest (= id de comando_dispositivo) */
  id: number | null;
  /** '0' = OK; otro valor = error del equipo */
  returnCode: string | null;
  cmd: string | null;
}

/** Parser minimo de 'a=1&b=2' sin depender de globals (lib pura). */
function parseQueryPairs(s: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const pair of s.split('&')) {
    const eq = pair.indexOf('=');
    if (eq <= 0) continue;
    try {
      out.set(decodeURIComponent(pair.slice(0, eq)), decodeURIComponent(pair.slice(eq + 1)));
    } catch {
      out.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
  }
  return out;
}

/** Body de POST /iclock/devicecmd: 'ID=123&Return=0&CMD=DATA' (formato querystring). */
export function parseDevicecmdAck(body: string): DevicecmdAck[] {
  const acks: DevicecmdAck[] = [];
  for (const line of body.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    const params = parseQueryPairs(trimmed);
    const id = toIntOrNull(params.get('ID'));
    if (id === null && !params.has('Return')) continue;
    acks.push({
      id,
      returnCode: params.get('Return') ?? null,
      cmd: params.get('CMD') ?? null,
    });
  }
  return acks;
}

/**
 * Parametro TimeZone del handshake / intercambio push, a partir del offset
 * en minutos respecto de UTC (ej. La Paz = -240). Regla de la spec
 * (Attendance PUSH V4.0 § 6): entero; entre -12 y 12 son HORAS enteras,
 * fuera de +-60 son MINUTOS (medias horas: 330 = UTC+5:30).
 */
export function timeZoneParam(offsetMin: number): string {
  return offsetMin % 60 === 0 ? String(offsetMin / 60) : String(offsetMin);
}

/**
 * Respuesta del handshake GET /iclock/cdata?SN=...
 * Stamp=9999: "ya tengo todo" — el historico se pide con DATA QUERY ATTLOG
 * via /getrequest (leccion v1.6/v1.7 de V1: Stamp=0 NO dispara el dump).
 * TimeZone: los firmwares 2.x NO tienen comando de hora — sincronizan el
 * reloj con el header HTTP Date (GMT) y lo pasan a local con ESTA zona. Sin
 * ella usan la suya: los M2F PRO-UD venian en GMT-3 y marcaban todo +1h.
 */
export function buildHandshakeResponse(sn: string, tzOffsetMin = -240): string {
  return (
    `GET OPTION FROM: ${sn}\n` +
    'Stamp=9999\n' +
    'OpStamp=9999\n' +
    'ErrorDelay=30\n' +
    'Delay=10\n' +
    'TransTimes=00:00;23:59\n' +
    'TransInterval=1\n' +
    'TransFlag=1111111111\n' +
    `TimeZone=${timeZoneParam(tzOffsetMin)}\n` +
    'Realtime=1\n' +
    'Encrypt=0\n'
  );
}

/**
 * Respuesta de /getrequest con comandos pendientes: 'C:<id>:<cmd>' por linea.
 * El id es el de comando_dispositivo — el equipo lo devuelve como CmdId en el
 * ACK, cerrando el ciclo (ADR-008). Campos del cmd separados por TAB, nunca
 * espacios (trampa 9.1 de V1).
 */
export function formatCommands(cmds: Array<{ id: number; cmd: string }>): string {
  return cmds.map((c) => `C:${c.id}:${c.cmd}`).join('\n') + '\n';
}

/** Comando para pedir todo el historico de marcas del equipo. */
export function cmdQueryAttlog(
  desde = '2015-01-01 00:00:00',
  hasta = '2099-12-31 23:59:59',
): string {
  return `DATA QUERY ATTLOG StartTime=${desde}\tEndTime=${hasta}`;
}

/** Comando para pedir los datos (nombre) de un PIN concreto. */
export function cmdQueryUserinfo(pin: string): string {
  return `DATA QUERY USERINFO PIN=${pin}`;
}

// ============ PUSH protocol 3.x (SenseFace/SpeedFace, firmware nuevo) ============
// Estos equipos, tras el handshake, hacen POST /iclock/registry y esperan un
// RegistryCode; sin el, reintentan el registro para siempre y NUNCA llaman a
// /getrequest ni empujan marcas (visto con SenseFace 2A, pushver=3.1.2).

/**
 * Body de POST /iclock/registry: pares 'clave=valor' separados por coma (a
 * veces por salto de linea), con claves a veces prefijadas por '~'.
 * Ej: '~DeviceName=SenseFace 2A,FirmVer=...,PushVersion=3.1.2'
 */
export function parseRegistryBody(body: string): Record<string, string> {
  const info: Record<string, string> = {};
  for (const line of body.split('\n')) {
    for (const part of line.split(',')) {
      const eq = part.indexOf('=');
      if (eq <= 0) continue;
      const key = part.slice(0, eq).trim().replace(/^~/, '');
      if (!key) continue;
      info[key] = part.slice(eq + 1).trim();
    }
  }
  return info;
}

/**
 * Lineas informativas del body de POST /iclock/devicecmd. En el protocolo
 * clasico, la respuesta al comando INFO llega en el mismo body que el ACK:
 * la linea 'ID=..&Return=0&CMD=INFO' seguida de la ficha del equipo como
 * 'clave=valor' (por linea o separadas por coma, con prefijo ~ opcional).
 * Devuelve solo la ficha; las lineas de ACK (contienen '&') se excluyen.
 */
export function parseDevicecmdInfo(body: string): Record<string, string> {
  const lineas = body.split('\n').filter((l) => !l.includes('&') && l.includes('='));
  return parseRegistryBody(lineas.join('\n'));
}

/**
 * Body de POST /iclock/cdata?table=rtlog (equipos PUSH 3.x, DeviceType=acc):
 * un evento por linea, campos 'clave=valor' separados por TAB. Linea real de
 * un SenseFace 2A:
 *   time=2026-08-26 09:32:14\tpin=4\tcardno=0\teventaddr=1\tevent=3\t
 *   inoutstatus=0\tverifytype=1\tindex=58\t...
 * Solo interesan los eventos con pin (verificacion de una persona); pin=0 o
 * ausente son eventos de puerta/alarma. Mapeo a AttlogRecord:
 * status <- inoutstatus (misma pista 0=entrada/1=salida), verify <- verifytype.
 */
export function parseRtlog(body: string): { records: AttlogRecord[]; invalid: string[] } {
  const records: AttlogRecord[] = [];
  const invalid: string[] = [];
  for (const line of body.split('\n')) {
    const raw = line.replace(/\r$/, '');
    if (raw.trim() === '') continue;
    const fields = new Map<string, string>();
    for (const part of raw.split('\t')) {
      const eq = part.indexOf('=');
      if (eq > 0) fields.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
    }
    const pin = fields.get('pin');
    const time = fields.get('time');
    if (!time || !TIME_RE.test(time)) {
      invalid.push(raw);
      continue;
    }
    if (!pin || pin === '0') continue; // evento de puerta/alarma, no una marca
    records.push({
      pin,
      time,
      status: toIntOrNull(fields.get('inoutstatus')),
      verify: toIntOrNull(fields.get('verifytype')),
      raw,
    });
  }
  return { records, invalid };
}

/**
 * El equipo habla PUSH >= 3 (sintaxis tablename/querydata). OJO: anunciar
 * pushver NO alcanza — los M2F PRO-UD anuncian 2.4.1 y rechazan la sintaxis
 * 3.x con Return=-1004; hay que mirar la version mayor.
 * Acepta el JSON de dispositivo.info ('PushVersion': '2.4.1' del handshake
 * o 'Ver 3.1.0S-20241113' del registry).
 */
export function esPush3x(info: unknown): boolean {
  if (typeof info !== 'object' || info === null) return false;
  const pv = (info as Record<string, unknown>)['PushVersion'];
  if (typeof pv !== 'string') return false;
  const mayor = Number.parseInt(/\d+/.exec(pv)?.[0] ?? '', 10);
  return !Number.isNaN(mayor) && mayor >= 3;
}

/**
 * Consulta de tablas del PUSH 3.x. La sintaxis vieja (DATA QUERY ATTLOG /
 * USERINFO) es rechazada por estos firmwares con Return=-629; esta responde
 * via POST /iclock/querydata. 'user' = registrados con nombre,
 * 'transaction' = historico de marcas.
 */
export function cmdQueryTabla(tabla: 'user' | 'transaction'): string {
  return `DATA QUERY tablename=${tabla},fielddesc=*,filter=*`;
}

/**
 * time_second de la tabla transaction: codificacion de equipos de acceso ZK
 * (NO es epoch): meses de 31 dias fijos, anios de 12*31 dias, base 2000.
 */
export function decodeZkTimeSecond(t: number): string {
  const seg = t % 60;
  t = Math.floor(t / 60);
  const min = t % 60;
  t = Math.floor(t / 60);
  const hora = t % 24;
  t = Math.floor(t / 24);
  const dia = (t % 31) + 1;
  t = Math.floor(t / 31);
  const mes = (t % 12) + 1;
  const anio = Math.floor(t / 12) + 2000;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${anio}-${p(mes)}-${p(dia)} ${p(hora)}:${p(min)}:${p(seg)}`;
}

function parseTabFields(raw: string, prefijo: string): Map<string, string> | null {
  if (!raw.startsWith(prefijo)) return null;
  const fields = new Map<string, string>();
  for (const part of raw.slice(prefijo.length).split('\t')) {
    const eq = part.indexOf('=');
    if (eq > 0) fields.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
  }
  return fields;
}

export interface QuerydataUser {
  pin: string;
  name: string | null;
  raw: string;
}

/**
 * Body de POST /iclock/querydata?tablename=user (respuesta a cmdQueryTabla):
 * 'user uid=1\tcardno=..\tpin=1\t..\tname=Alejandro.Larrea\t..' por linea.
 * Linea real capturada de un SenseFace 2A en produccion (2026-08-26).
 */
export function parseQuerydataUsers(body: string): QuerydataUser[] {
  const users: QuerydataUser[] = [];
  for (const line of body.split('\n')) {
    const raw = line.replace(/\r$/, '');
    const fields = parseTabFields(raw, 'user ');
    if (!fields) continue;
    const pin = fields.get('pin');
    if (!pin) continue;
    const name = fields.get('name');
    users.push({ pin, name: name && name !== '' ? name : null, raw });
  }
  return users;
}

/**
 * Body de POST /iclock/querydata?tablename=transaction:
 * 'transaction index=27\tcardno=0\tpin=0\tverified=200\tdoorid=1\t
 *  eventtype=206\tinoutstate=2\ttime_second=816664398' por linea.
 * pin=0 son eventos de puerta/sistema, no marcas. Mapeo a AttlogRecord:
 * status <- inoutstate, verify <- verified.
 */
export function parseQuerydataTransactions(body: string): {
  records: AttlogRecord[];
  invalid: string[];
} {
  const records: AttlogRecord[] = [];
  const invalid: string[] = [];
  for (const line of body.split('\n')) {
    const raw = line.replace(/\r$/, '');
    if (raw.trim() === '') continue;
    const fields = parseTabFields(raw, 'transaction ');
    if (!fields) {
      invalid.push(raw);
      continue;
    }
    const pin = fields.get('pin');
    const timeSecond = toIntOrNull(fields.get('time_second'));
    if (timeSecond === null) {
      invalid.push(raw);
      continue;
    }
    if (!pin || pin === '0') continue; // evento de puerta/sistema
    records.push({
      pin,
      time: decodeZkTimeSecond(timeSecond),
      status: toIntOrNull(fields.get('inoutstate')),
      verify: toIntOrNull(fields.get('verified')),
      raw,
    });
  }
  return { records, invalid };
}

/**
 * Respuesta a POST /iclock/registry. El codigo (max 32 bytes) es arbitrario;
 * lo derivamos del SN para que sea estable entre re-registros.
 */
export function buildRegistryResponse(sn: string): string {
  return `RegistryCode=V2${sn.replace(/[^A-Za-z0-9]/g, '').slice(0, 30)}`;
}

/**
 * Respuesta al intercambio de configuracion POST/GET /iclock/push del
 * protocolo 3.x. Mismos tiempos que el handshake clasico.
 */
export function buildPushConfigResponse(sn: string, tzOffsetMin = -240): string {
  const code = buildRegistryResponse(sn).replace('RegistryCode=', '');
  return (
    'ServerVersion=3.1.2\n' +
    'ServerName=ADMS\n' +
    'PushVersion=3.1.2\n' +
    'ErrorDelay=30\n' +
    'RequestDelay=10\n' +
    'TransTimes=00:00;23:59\n' +
    'TransInterval=1\n' +
    'TransTables=User Transaction\n' +
    `TimeZone=${timeZoneParam(tzOffsetMin)}\n` +
    'Realtime=1\n' +
    `SessionID=${code}\n` +
    'TimeoutSec=10\n'
  );
}
