import { computed, Injectable, signal } from '@angular/core';

export type FasePomodoro = 'foco' | 'descanso' | 'descansoLargo';
export type EstadoPomodoro = 'parado' | 'corriendo' | 'pausado';
export type SonidoPomodoro = 'timbre' | 'campana' | 'beep' | 'digital' | 'ninguno';

export interface ConfigPomodoro {
  foco: number; // minutos
  descanso: number;
  descansoLargo: number;
}

export const SONIDOS: Array<{ value: SonidoPomodoro; label: string }> = [
  { value: 'timbre', label: 'Timbre' },
  { value: 'campana', label: 'Campana' },
  { value: 'beep', label: 'Beep' },
  { value: 'digital', label: 'Digital' },
  { value: 'ninguno', label: 'Sin sonido' },
];

const CONFIG_DEFAULT: ConfigPomodoro = { foco: 25, descanso: 5, descansoLargo: 15 };
const CLAVE = 'gx-pomodoro';

const ETIQUETA: Record<FasePomodoro, string> = {
  foco: 'Foco',
  descanso: 'Descanso',
  descansoLargo: 'Descanso largo',
};

/** Colores de Pomofocus: rojo foco, verde azulado descanso, azul largo. */
const COLOR_FASE: Record<FasePomodoro, string> = {
  foco: '#ba4949',
  descanso: '#38858a',
  descansoLargo: '#397097',
};

interface EstadoGuardado {
  fase: FasePomodoro;
  estado: EstadoPomodoro;
  fin: number | null; // timestamp de termino cuando corre
  restanteMs: number; // lo que queda cuando esta pausado/parado
  ciclo: number; // 1..4: cada 4 focos toca descanso largo
  dia: string; // YYYY-MM-DD del contador de hoy
  hechos: number; // focos completados hoy
  config: ConfigPomodoro;
  sonido?: SonidoPomodoro;
  volumen?: number; // 0..100
}

/**
 * Pomodoro general (estilo Pomofocus): 4 focos con descansos cortos y uno
 * largo al final de la vuelta. Vive como servicio root con el estado en
 * localStorage y el reloj contra timestamp de fin, asi sobrevive a
 * navegacion y recargas sin atrasarse. Muestra el tiempo en el titulo de
 * la pestania y avisa con un tono al terminar cada fase.
 */
@Injectable({ providedIn: 'root' })
export class PomodoroService {
  readonly fase = signal<FasePomodoro>('foco');
  readonly estado = signal<EstadoPomodoro>('parado');
  readonly ciclo = signal(1);
  readonly hechos = signal(0);
  readonly config = signal<ConfigPomodoro>({ ...CONFIG_DEFAULT });
  readonly sonido = signal<SonidoPomodoro>('timbre');
  readonly volumen = signal(60);
  private readonly restanteMs = signal(CONFIG_DEFAULT.foco * 60_000);

  readonly etiquetaFase = computed(() => ETIQUETA[this.fase()]);
  readonly color = computed(() => COLOR_FASE[this.fase()]);
  readonly restanteTexto = computed(() => {
    const total = Math.max(0, Math.round(this.restanteMs() / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  });
  /** Para el anillo de progreso: 0 (recien empieza) a 1 (termino). */
  readonly progreso = computed(() => {
    const total = this.duracionMs(this.fase());
    return total > 0 ? Math.min(1, 1 - this.restanteMs() / total) : 0;
  });

  private fin: number | null = null;
  private intervalo: ReturnType<typeof setInterval> | null = null;
  private readonly tituloOriginal = document.title;

  constructor() {
    this.cargar();
  }

  iniciar(): void {
    if (this.estado() === 'corriendo') return;
    if (this.estado() === 'parado') this.restanteMs.set(this.duracionMs(this.fase()));
    this.fin = Date.now() + this.restanteMs();
    this.estado.set('corriendo');
    this.arrancarReloj();
    this.guardar();
  }

  pausar(): void {
    if (this.estado() !== 'corriendo') return;
    this.restanteMs.set(Math.max(0, (this.fin ?? 0) - Date.now()));
    this.fin = null;
    this.estado.set('pausado');
    this.pararReloj();
    this.actualizarTitulo();
    this.guardar();
  }

  /** Vuelve a dejar la fase actual completa, sin correr. */
  reiniciar(): void {
    this.pararReloj();
    this.fin = null;
    this.estado.set('parado');
    this.restanteMs.set(this.duracionMs(this.fase()));
    document.title = this.tituloOriginal;
    this.guardar();
  }

  /** Cambiar de fase a mano (como las pestanias de Pomofocus). */
  elegirFase(fase: FasePomodoro): void {
    this.fase.set(fase);
    this.reiniciar();
  }

  /** Saltar al final de la fase actual (no suma pomodoro si era foco). */
  saltar(): void {
    this.avanzar(false);
  }

  cambiarConfig(parte: keyof ConfigPomodoro, minutos: number): void {
    this.config.update((c) => ({ ...c, [parte]: minutos }));
    if (this.estado() === 'parado') this.restanteMs.set(this.duracionMs(this.fase()));
    this.guardar();
  }

  /** Cambia el tono y lo hace sonar de muestra. */
  cambiarSonido(sonido: SonidoPomodoro): void {
    this.sonido.set(sonido);
    this.guardar();
    this.sonar();
  }

  cambiarVolumen(volumen: number): void {
    this.volumen.set(Math.max(0, Math.min(100, Math.round(volumen))));
    this.guardar();
  }

  probarSonido(): void {
    this.sonar();
  }

  // ---------- interno ----------

  private tick(): void {
    const resta = Math.max(0, (this.fin ?? 0) - Date.now());
    this.restanteMs.set(resta);
    this.actualizarTitulo();
    if (resta <= 0) {
      this.sonar();
      this.avanzar(true);
    }
  }

  /** Fase cumplida: contarla si corresponde y dejar lista la siguiente. */
  private avanzar(contar: boolean): void {
    this.pararReloj();
    this.fin = null;
    if (this.fase() === 'foco') {
      if (contar) this.sumarHecho();
      this.fase.set(this.ciclo() >= 4 ? 'descansoLargo' : 'descanso');
    } else {
      // termino un descanso: arranca el siguiente foco de la vuelta
      this.ciclo.update((c) => (this.fase() === 'descansoLargo' ? 1 : c + 1));
      this.fase.set('foco');
    }
    this.estado.set('parado');
    this.restanteMs.set(this.duracionMs(this.fase()));
    document.title = this.tituloOriginal;
    this.guardar();
  }

  private sumarHecho(): void {
    const hoy = hoyIso();
    // el contador es "de hoy": al cambiar el dia arranca de cero
    this.hechos.update((h) => h + 1);
    localStorage.setItem(
      CLAVE + ':hechos',
      JSON.stringify({ dia: hoy, hechos: this.hechos() }),
    );
  }

  private duracionMs(fase: FasePomodoro): number {
    return this.config()[fase] * 60_000;
  }

  private arrancarReloj(): void {
    this.pararReloj();
    this.intervalo = setInterval(() => this.tick(), 250);
    this.actualizarTitulo();
  }

  private pararReloj(): void {
    if (this.intervalo !== null) clearInterval(this.intervalo);
    this.intervalo = null;
  }

  private actualizarTitulo(): void {
    if (this.estado() === 'parado') return;
    const pausa = this.estado() === 'pausado' ? ' (pausa)' : '';
    document.title = `${this.restanteTexto()} ${this.etiquetaFase()}${pausa} - Gemmatex`;
  }

  /** Toca el tono elegido, sintetizado con WebAudio (sin archivos de audio). */
  private sonar(): void {
    if (this.sonido() === 'ninguno' || this.volumen() === 0) return;
    try {
      const ctx = new AudioContext();
      void ctx.resume();
      const duracion = TONOS[this.sonido() as Exclude<SonidoPomodoro, 'ninguno'>](
        ctx,
        this.volumen() / 100,
      );
      setTimeout(() => void ctx.close(), duracion * 1000 + 500);
    } catch {
      // sin audio (permisos/navegador): el cambio de fase ya se ve en pantalla
    }
  }

  private guardar(): void {
    const estado: EstadoGuardado = {
      fase: this.fase(),
      estado: this.estado(),
      fin: this.fin,
      restanteMs: this.restanteMs(),
      ciclo: this.ciclo(),
      dia: hoyIso(),
      hechos: this.hechos(),
      config: this.config(),
      sonido: this.sonido(),
      volumen: this.volumen(),
    };
    localStorage.setItem(CLAVE, JSON.stringify(estado));
  }

  private cargar(): void {
    try {
      const hechosCrudo = localStorage.getItem(CLAVE + ':hechos');
      if (hechosCrudo) {
        const h = JSON.parse(hechosCrudo) as { dia: string; hechos: number };
        if (h.dia === hoyIso()) this.hechos.set(h.hechos);
      }
      const crudo = localStorage.getItem(CLAVE);
      if (!crudo) return;
      const g = JSON.parse(crudo) as EstadoGuardado;
      this.fase.set(g.fase);
      this.ciclo.set(g.ciclo || 1);
      this.config.set({ ...CONFIG_DEFAULT, ...g.config });
      if (g.sonido) this.sonido.set(g.sonido);
      if (typeof g.volumen === 'number') this.volumen.set(g.volumen);
      if (g.estado === 'corriendo' && g.fin) {
        if (g.fin <= Date.now()) {
          // termino mientras la pestania estaba cerrada: contarlo y avanzar
          this.estado.set('corriendo');
          this.fin = g.fin;
          this.avanzar(g.fase === 'foco' && g.dia === hoyIso());
        } else {
          this.fin = g.fin;
          this.restanteMs.set(g.fin - Date.now());
          this.estado.set('corriendo');
          this.arrancarReloj();
        }
      } else {
        this.estado.set(g.estado === 'pausado' ? 'pausado' : 'parado');
        this.restanteMs.set(
          g.estado === 'pausado' ? g.restanteMs : this.duracionMs(this.fase()),
        );
      }
    } catch {
      // estado corrupto: se arranca de cero
    }
  }
}

function hoyIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------- tonos sintetizados ----------
// Cada tono recibe el contexto y el volumen (0..1) y devuelve cuanto dura (s).

/**
 * Una campanada: parciales inarmonicos (como una campana real) que caen
 * exponencialmente. Sirve de base para el timbre y la campana.
 */
function campanada(ctx: AudioContext, freq: number, t0: number, dur: number, vol: number): void {
  const parciales: Array<[number, number]> = [
    [1, 1],
    [2.0, 0.5],
    [2.9, 0.28],
    [4.2, 0.14],
  ];
  for (const [ratio, peso] of parciales) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq * ratio;
    osc.connect(gain);
    gain.connect(ctx.destination);
    const pico = Math.max(0.28 * vol * peso, 0.0001);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(pico, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.start(t0);
    osc.stop(t0 + dur);
  }
}

function pitido(
  ctx: AudioContext,
  freq: number,
  t0: number,
  dur: number,
  vol: number,
  tipo: OscillatorType = 'sine',
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = tipo;
  osc.frequency.value = freq;
  osc.connect(gain);
  gain.connect(ctx.destination);
  const pico = Math.max(0.2 * vol, 0.0001);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(pico, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

const TONOS: Record<Exclude<SonidoPomodoro, 'ninguno'>, (ctx: AudioContext, vol: number) => number> = {
  // ding-dong de timbre de puerta, dos veces
  timbre: (ctx, vol) => {
    const t = ctx.currentTime;
    campanada(ctx, 659.25, t, 0.8, vol); // mi5
    campanada(ctx, 523.25, t + 0.4, 1.1, vol); // do5
    campanada(ctx, 659.25, t + 1.3, 0.8, vol);
    campanada(ctx, 523.25, t + 1.7, 1.3, vol);
    return 3.0;
  },
  // tres campanadas graves, tipo campana de iglesia
  campana: (ctx, vol) => {
    const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) campanada(ctx, 392, t + i * 0.9, 1.9, vol); // sol4
    return 3.8;
  },
  // el clasico: tres tonos cortos
  beep: (ctx, vol) => {
    const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) pitido(ctx, 880, t + i * 0.35, 0.28, vol);
    return 1.3;
  },
  // alarma digital: dos rafagas de pitidos rapidos
  digital: (ctx, vol) => {
    const t = ctx.currentTime;
    for (let rafaga = 0; rafaga < 2; rafaga++) {
      for (let i = 0; i < 4; i++) {
        pitido(ctx, 1318.5, t + rafaga * 0.75 + i * 0.13, 0.07, vol * 0.7, 'square');
      }
    }
    return 1.7;
  },
};
