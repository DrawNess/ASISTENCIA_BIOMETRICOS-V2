/**
 * Simulador de biometrico ZKTeco (ADMS push).
 * La pieza que V1 nunca tuvo: el receptor se desarrolla contra esto,
 * nunca contra los equipos de produccion (docs/08 § 3).
 *
 * Uso:
 *   pnpm fake-device -- --sn FAKE001 --server http://localhost:8000 --empleados 5 --marcar-ahora
 *   pnpm fake-device -- --sn FAKE001 --dump-historico 500 --loop 60
 *
 * --loop N: pollea /getrequest cada 5s durante N segundos, respondiendo a
 *   DATA QUERY ATTLOG (dump en paquetes de 128) y DATA QUERY USERINFO (nombres).
 */

interface Args {
  sn: string;
  server: string;
  empleados: number;
  marcarAhora: boolean;
  dumpHistorico: number;
  loopSegundos: number;
}

function parseArgs(): Args {
  const argv = process.argv.slice(2);
  const get = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  return {
    sn: get('--sn') ?? 'FAKE001',
    server: (get('--server') ?? 'http://localhost:8000').replace(/\/$/, ''),
    empleados: Number(get('--empleados') ?? 5),
    marcarAhora: argv.includes('--marcar-ahora'),
    dumpHistorico: Number(get('--dump-historico') ?? 0),
    loopSegundos: Number(get('--loop') ?? 30),
  };
}

const NOMBRES = [
  'MARIA QUISPE',
  'CARLOS MAMANI',
  'ANA FLORES',
  'JORGE CONDORI',
  'LUCIA CHOQUE',
  'PEDRO APAZA',
  'ROSA TICONA',
  'DAVID HUANCA',
  'ELENA VARGAS',
  'MIGUEL POMA',
];

const CHUNK = 128;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function fmt(d: Date): string {
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
}

/** Determinista por (pin, dia): mismas marcas en cada corrida. */
function marcasDelDia(pin: number, dia: Date): string[] {
  const semilla = pin * 31 + dia.getDate() * 7 + dia.getMonth();
  const jitter = (base: number, rango: number) => base + ((semilla * 13 + base) % rango);
  const conHora = (h: number, m: number) => {
    const d = new Date(dia);
    d.setHours(h, m, (semilla * 7) % 60, 0);
    return fmt(d);
  };
  const dow = dia.getDay();
  if (dow === 0) return []; // domingo
  if (dow === 6) return [conHora(8, jitter(38, 10)), conHora(13, jitter(0, 8))];
  return [
    conHora(8, jitter(35, 25)), // entrada ~08:35-09:00
    conHora(13, jitter(0, 6)),
    conHora(14, jitter(0, 8)),
    conHora(18, jitter(25, 12)),
  ];
}

class FakeDevice {
  constructor(private readonly args: Args) {}

  private url(path: string, extra = ''): string {
    return `${this.args.server}${path}?SN=${this.args.sn}${extra}`;
  }

  async handshake(): Promise<void> {
    const res = await fetch(this.url('/iclock/cdata'));
    const text = await res.text();
    console.log(
      `[handshake] ${res.status}:\n${text.trim().split('\n').slice(0, 3).join(' | ')} ...`,
    );
  }

  async pushAttlog(lineas: string[], extraQuery = ''): Promise<void> {
    const body = lineas.join('\n') + '\n';
    const res = await fetch(this.url('/iclock/cdata', `&table=ATTLOG&Stamp=9999${extraQuery}`), {
      method: 'POST',
      body,
    });
    console.log(`[push ATTLOG] ${lineas.length} marcas -> ${res.status} ${await res.text()}`);
  }

  async marcarAhora(): Promise<void> {
    const hoy = new Date();
    const lineas: string[] = [];
    for (let pin = 1; pin <= this.args.empleados; pin++) {
      for (const t of marcasDelDia(pin, hoy)) {
        lineas.push(`${pin}\t${t}\t0\t1`);
      }
    }
    await this.pushAttlog(lineas);
  }

  /** Dump historico en paquetes de 128 con PackCnt/PackIdx/CmdId, como el firmware real. */
  async dumpHistorico(total: number, cmdId: number | null): Promise<void> {
    const lineas: string[] = [];
    const dia = new Date();
    let pin = 1;
    while (lineas.length < total) {
      dia.setDate(dia.getDate() - (pin === 1 ? 1 : 0));
      for (const t of marcasDelDia(pin, dia)) {
        if (lineas.length >= total) break;
        lineas.push(`${pin}\t${t}\t0\t1`);
      }
      pin = (pin % this.args.empleados) + 1;
    }
    const packs = Math.ceil(lineas.length / CHUNK);
    for (let i = 0; i < packs; i++) {
      const chunk = lineas.slice(i * CHUNK, (i + 1) * CHUNK);
      const extra = `&Count=${chunk.length}&PackCnt=${packs}&PackIdx=${i + 1}${cmdId ? `&CmdId=${cmdId}` : ''}`;
      await this.pushAttlog(chunk, extra);
      await sleep(150);
    }
    console.log(`[dump] ${lineas.length} marcas en ${packs} paquetes`);
  }

  async pushUserinfo(pin: string): Promise<void> {
    const nombre = NOMBRES[(Number(pin) - 1) % NOMBRES.length];
    const body = `USER PIN=${pin}\tName=${nombre}\tPri=0\tPasswd=\tCard=\tGrp=1\tTZ=0\n`;
    const res = await fetch(this.url('/iclock/cdata', '&table=OPERLOG'), { method: 'POST', body });
    console.log(`[push USERINFO] PIN=${pin} Name=${nombre} -> ${res.status}`);
  }

  async ack(cmdId: number, ok = true): Promise<void> {
    const body = `ID=${cmdId}&Return=${ok ? '0' : '-1'}&CMD=DATA`;
    await fetch(this.url('/iclock/devicecmd'), { method: 'POST', body });
    console.log(`[ack] CmdId=${cmdId} Return=${ok ? 0 : -1}`);
  }

  /** Poll de comandos como el equipo real (cada ~5s). */
  async loop(segundos: number): Promise<void> {
    const hasta = Date.now() + segundos * 1000;
    console.log(`[loop] polleando /getrequest por ${segundos}s...`);
    while (Date.now() < hasta) {
      const res = await fetch(this.url('/iclock/getrequest'));
      const text = (await res.text()).trim();
      if (text !== 'OK' && text !== '') {
        for (const linea of text.split('\n')) {
          const m = linea.match(/^C:(\d+):(.*)$/);
          if (!m) continue;
          const cmdId = Number(m[1]);
          const cmd = m[2] ?? '';
          console.log(`[cmd] ${linea.slice(0, 80)}`);
          if (cmd.startsWith('DATA QUERY ATTLOG')) {
            await this.dumpHistorico(this.args.dumpHistorico || 300, cmdId);
            await this.ack(cmdId);
          } else if (cmd.startsWith('DATA QUERY USERINFO')) {
            const pin = cmd.match(/PIN=(\S+)/)?.[1] ?? '1';
            await this.pushUserinfo(pin);
            await this.ack(cmdId);
          } else {
            await this.ack(cmdId, false);
          }
        }
      }
      await sleep(5000);
    }
    console.log('[loop] fin');
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function main(): Promise<void> {
  const args = parseArgs();
  const device = new FakeDevice(args);
  console.log(`Simulador ${args.sn} -> ${args.server}`);
  await device.handshake();
  if (args.marcarAhora) await device.marcarAhora();
  if (args.dumpHistorico > 0 && !process.argv.includes('--loop')) {
    await device.dumpHistorico(args.dumpHistorico, null);
  }
  if (process.argv.includes('--loop')) await device.loop(args.loopSegundos);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
