/**
 * Simulador de biometrico ZKTeco (ADMS push).
 * La pieza que V1 nunca tuvo: el receptor se desarrolla contra esto,
 * nunca contra los equipos de produccion (docs/08 § 3).
 *
 * Uso:
 *   pnpm fake-device -- --sn FAKE001 --server http://localhost:8000 --empleados 5 --marcar-ahora
 *   pnpm fake-device -- --sn FAKE001 --dump-historico 500 --loop 60
 *   pnpm fake-device -- --sn FAKE3X --pushver3 --marcar-ahora   (firmware nuevo, SenseFace)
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
  pushver3: boolean;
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
    pushver3: argv.includes('--pushver3'),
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
    const extra = this.args.pushver3
      ? '&options=all&pushver=3.1.2&DeviceType=acc&PushOptionsFlag=1'
      : '';
    const res = await fetch(this.url('/iclock/cdata', extra));
    const text = await res.text();
    console.log(
      `[handshake] ${res.status}:\n${text.trim().split('\n').slice(0, 3).join(' | ')} ...`,
    );
  }

  /**
   * Flujo de registro del PUSH 3.x (SenseFace 2A real, pushver=3.1.2): el
   * equipo POSTea /iclock/registry y NO sigue (ni getrequest ni marcas)
   * hasta recibir un RegistryCode. Luego intercambia config en /iclock/push.
   */
  async registryPush3(): Promise<void> {
    const body =
      '~DeviceName=SenseFace 2A,FirmVer=1.0.9,PushVersion=3.1.2,~SerialNumber=' + this.args.sn;
    const res = await fetch(this.url('/iclock/registry'), { method: 'POST', body });
    const text = (await res.text()).trim();
    console.log(`[registry] ${res.status} ${text}`);
    if (res.status !== 200 || !text.includes('RegistryCode=')) {
      throw new Error('registro PUSH 3.x rechazado: el equipo real quedaria en bucle');
    }
    const cfg = await fetch(this.url('/iclock/push'), { method: 'POST', body: '' });
    const cfgText = (await cfg.text()).trim();
    console.log(`[push-config] ${cfg.status}: ${cfgText.split('\n').slice(0, 4).join(' | ')} ...`);
    if (cfg.status !== 200) throw new Error('intercambio /iclock/push fallo');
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
    if (this.args.pushver3) {
      // SenseFace real: cada marca llega como un POST rtlog individual
      let index = 1;
      for (let pin = 1; pin <= this.args.empleados; pin++) {
        for (const t of marcasDelDia(pin, hoy)) {
          const body =
            `time=${t}\tpin=${pin}\tcardno=0\teventaddr=1\tevent=3\tinoutstatus=0\t` +
            `verifytype=1\tindex=${index++}\tsitecode=0\tlinkid=0\tmaskflag=0\t` +
            `temperature=0\tconvtemperature=0\r\n`;
          const res = await fetch(this.url('/iclock/cdata', '&table=rtlog'), {
            method: 'POST',
            body,
          });
          console.log(`[push rtlog] pin=${pin} ${t} -> ${res.status} ${await res.text()}`);
        }
      }
      return;
    }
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

  async ack(cmdId: number, ok = true, retorno?: string): Promise<void> {
    const r = retorno ?? (ok ? '0' : '-1');
    const body = `ID=${cmdId}&Return=${r}&CMD=DATA`;
    await fetch(this.url('/iclock/devicecmd'), { method: 'POST', body });
    console.log(`[ack] CmdId=${cmdId} Return=${r}`);
  }

  /** Codificacion time_second de equipos de acceso ZK (meses de 31 dias). */
  private zkTimeSecond(t: string): number {
    const [fecha = '', hora = ''] = t.split(' ');
    const [y = 2000, mo = 1, d = 1] = fecha.split('-').map(Number);
    const [h = 0, mi = 0, s = 0] = hora.split(':').map(Number);
    return (((y - 2000) * 12 + (mo - 1)) * 31 + (d - 1)) * 86400 + h * 3600 + mi * 60 + s;
  }

  /** Respuesta a DATA QUERY tablename=user (formato real del SenseFace 2A). */
  async pushQuerydataUsers(cmdId: number): Promise<number> {
    const lineas: string[] = [];
    for (let pin = 1; pin <= this.args.empleados; pin++) {
      const nombre = (NOMBRES[(pin - 1) % NOMBRES.length] ?? 'SIN NOMBRE').replace(' ', '.');
      lineas.push(
        `user uid=${pin}\tcardno=\tpin=${pin}\tpassword=\tgroup=1\tstarttime=0\tendtime=0\t` +
          `name=${nombre}\tprivilege=0\tdisable=0\tverify=0`,
      );
    }
    const query = `&type=tabledata&cmdid=${cmdId}&tablename=user&count=${lineas.length}&packcnt=1&packidx=1`;
    const res = await fetch(this.url('/iclock/querydata', query), {
      method: 'POST',
      body: lineas.join('\r\n') + '\r\n',
    });
    console.log(`[querydata user] ${lineas.length} usuarios -> ${res.status}`);
    return lineas.length;
  }

  /** Respuesta a DATA QUERY tablename=transaction (historico 3.x). */
  async pushQuerydataTransactions(cmdId: number, dias = 3): Promise<number> {
    const lineas: string[] = [];
    let index = 1;
    for (let atras = dias; atras >= 1; atras--) {
      const dia = new Date();
      dia.setDate(dia.getDate() - atras);
      for (let pin = 1; pin <= this.args.empleados; pin++) {
        for (const t of marcasDelDia(pin, dia)) {
          lineas.push(
            `transaction index=${index++}\tcardno=0\tpin=${pin}\tverified=1\tdoorid=1\t` +
              `eventtype=0\tinoutstate=0\ttime_second=${this.zkTimeSecond(t)}`,
          );
        }
      }
    }
    const query = `&type=tabledata&cmdid=${cmdId}&tablename=transaction&count=${lineas.length}&packcnt=1&packidx=1`;
    const res = await fetch(this.url('/iclock/querydata', query), {
      method: 'POST',
      body: lineas.join('\r\n') + '\r\n',
    });
    console.log(`[querydata transaction] ${lineas.length} marcas -> ${res.status}`);
    return lineas.length;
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
          if (cmd.startsWith('DATA QUERY tablename=')) {
            // consultas PUSH 3.x: el firmware clasico las rechazaria
            if (!this.args.pushver3) {
              await this.ack(cmdId, false, '-629');
              continue;
            }
            const tabla = cmd.match(/tablename=(\w+)/)?.[1] ?? '';
            let count = 0;
            if (tabla === 'user') count = await this.pushQuerydataUsers(cmdId);
            else if (tabla === 'transaction') count = await this.pushQuerydataTransactions(cmdId);
            await this.ack(cmdId, true, String(count)); // Return = conteo (firmware real)
          } else if (cmd.startsWith('DATA QUERY ATTLOG')) {
            if (this.args.pushver3) {
              // sintaxis vieja: el SenseFace real responde -629
              await this.ack(cmdId, false, '-629');
              continue;
            }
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
  console.log(`Simulador ${args.sn} -> ${args.server}${args.pushver3 ? ' (PUSH 3.x)' : ''}`);
  await device.handshake();
  if (args.pushver3) await device.registryPush3();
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
