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
 * Respuesta del handshake GET /iclock/cdata?SN=...
 * Stamp=9999: "ya tengo todo" — el historico se pide con DATA QUERY ATTLOG
 * via /getrequest (leccion v1.6/v1.7 de V1: Stamp=0 NO dispara el dump).
 */
export function buildHandshakeResponse(sn: string): string {
  return (
    `GET OPTION FROM: ${sn}\n` +
    'Stamp=9999\n' +
    'OpStamp=9999\n' +
    'ErrorDelay=30\n' +
    'Delay=10\n' +
    'TransTimes=00:00;23:59\n' +
    'TransInterval=1\n' +
    'TransFlag=1111111111\n' +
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
