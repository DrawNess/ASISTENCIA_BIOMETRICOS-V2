import { Component, computed, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { PopoverModule } from 'primeng/popover';
import { SelectModule } from 'primeng/select';
import { ApiService, textoAsueto, type DiaReporteDto, type EmpleadoReporteDto } from '../../core/api.service';
import { PomodoroService, SONIDOS, type FasePomodoro } from '../../core/pomodoro.service';
import { capitalizar, DIAS_CORTOS, DIAS_SEMANA, MESES, sumarDias } from './inicio-util';

/** Rango de la linea del turno: de 06 a 20 h. */
const LINEA_DESDE = 6 * 60;
const LINEA_HASTA = 20 * 60;

/**
 * Mi dia (elegido el 2026-10-16): el reloj de la jornada en el panel azul con
 * el Pomodoro, el estado en un recuadro con borde de color, la linea del turno
 * y la semana. Las marcas vienen del biometrico: aca se ven, no se marcan.
 */
@Component({
  selector: 'app-mi-dia',
  imports: [FormsModule, RouterLink, ButtonModule, PopoverModule, SelectModule],
  templateUrl: './mi-dia.html',
  host: { style: 'display: contents' },
})
export class MiDia {
  private readonly api = inject(ApiService);
  protected readonly pomo = inject(PomodoroService);

  /** Hoy en la zona de la empresa (YYYY-MM-DD); null mientras no se sabe. */
  readonly hoy = input<string | null>(null);

  readonly miDia = signal<DiaReporteDto | null>(null);
  /** Hoy y los seis dias siguientes, con horario y marcas. */
  readonly semana = signal<DiaReporteDto[]>([]);
  readonly vinculado = signal(true);

  readonly duracionesFoco = [15, 25, 30, 45, 50];
  readonly duracionesDescanso = [5, 10, 15, 20];
  readonly sonidos = SONIDOS;
  readonly volumenes = [0, 20, 40, 60, 80, 100];
  readonly fases: Array<{ value: FasePomodoro; label: string }> = [
    { value: 'foco', label: 'Pomodoro' },
    { value: 'descanso', label: 'Descanso' },
    { value: 'descansoLargo', label: 'Descanso largo' },
  ];
  readonly horasLinea = ['06', '08', '10', '12', '14', '16', '18', '20'];

  /** Tic de a un segundo para el cronometro de la jornada. */
  private readonly ahora = signal(new Date());

  constructor() {
    const reloj = setInterval(() => this.ahora.set(new Date()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(reloj));
    effect(() => {
      const hoy = this.hoy();
      if (!hoy) return;
      void this.api
        .get<{ vinculado: boolean; empleado: EmpleadoReporteDto | null }>('/mi-asistencia', {
          desde: hoy,
          hasta: sumarDias(hoy, 6),
        })
        .then((a) => {
          this.vinculado.set(a.vinculado);
          const dias = a.empleado?.dias ?? [];
          this.miDia.set(dias.find((d) => d.fecha === hoy) ?? null);
          this.semana.set(dias.slice(0, 7));
        })
        .catch(() => this.vinculado.set(false));
    });
  }

  /**
   * Cronometro de jornada a partir de las marcas de hoy: corre desde la
   * entrada, se congela en el descanso y al marcar la salida queda el total
   * (el descanso marcado se descuenta).
   */
  readonly jornada = computed(() => {
    const dia = this.miDia();
    if (!dia || !this.vinculado()) return null;
    const marca = (rol: string) =>
      dia.asignaciones.find((a) => a.rol === rol)?.marca?.slice(0, 5) ?? null;
    const entrada = marca('entrada_jornada');
    if (!entrada) {
      // sin entrada no hay nada que cronometrar; solo se muestra en dia laborable
      return dia.laborable ? { estado: 'sin_entrada' as const, ms: 0, entrada: null } : null;
    }
    const e1 = horaDeHoy(entrada)!;
    const s1 = horaDeHoy(marca('salida_descanso'));
    const e2 = horaDeHoy(marca('entrada_descanso'));
    const s2 = horaDeHoy(marca('salida_jornada'));
    const ahora = this.ahora().getTime();

    let estado: 'trabajando' | 'descanso' | 'cerrada';
    let ms: number;
    if (s2) {
      estado = 'cerrada';
      ms = s1 && e2 ? s1 - e1 + (s2 - e2) : s2 - e1;
    } else if (e2) {
      estado = 'trabajando';
      ms = (s1 ?? e2) - e1 + (ahora - e2);
    } else if (s1) {
      estado = 'descanso';
      ms = s1 - e1;
    } else {
      estado = 'trabajando';
      ms = ahora - e1;
    }
    return { estado, ms: Math.max(0, ms), entrada };
  });

  /** El asueto de hoy, con el motivo (ADR-123): "Hoy tienes asueto: …". */
  readonly asuetoHoy = computed(() => {
    const a = this.miDia()?.asueto;
    return a ? { ...a, texto: textoAsueto(a) } : null;
  });

  /** Estado del reloj en palabras, con el color del borde. */
  readonly estadoReloj = computed<{ texto: string; punto: 'naranja' | 'verde' | 'gris' }>(() => {
    if (!this.vinculado())
      return { texto: 'Tu cuenta no está vinculada al biométrico', punto: 'gris' };
    const j = this.jornada();
    if (this.asuetoHoy()?.diaCompleto && (!j || j.estado === 'sin_entrada')) return { texto: 'Hoy tienes asueto', punto: 'verde' };
    if (!j) return { texto: 'Hoy no es día laborable', punto: 'gris' };
    switch (j.estado) {
      case 'sin_entrada':
        return { texto: 'Aún no marcaste entrada', punto: 'naranja' };
      case 'trabajando':
        return { texto: 'Trabajando', punto: 'verde' };
      case 'descanso':
        return { texto: 'En descanso', punto: 'naranja' };
      default:
        return { texto: 'Jornada cerrada', punto: 'gris' };
    }
  });

  /**
   * Debajo del reloj: a que hora entraste y cuanto falta para completar la
   * jornada; sin entrada, a que hora es.
   */
  readonly pieReloj = computed<string | null>(() => {
    const dia = this.miDia();
    const j = this.jornada();
    if (!dia || !j) return null;
    if (j.estado === 'sin_entrada') {
      const e = dia.asignaciones.find((a) => a.rol === 'entrada_jornada')?.esperado;
      return e ? `Tu entrada es a las ${e.slice(0, 5)}` : null;
    }
    const entro = `Entraste a las ${j.entrada}`;
    if (j.estado === 'cerrada') return entro;
    const esperados = this.minutosEsperados(dia);
    const falta = esperados === null ? null : esperados - Math.floor(j.ms / 60000);
    if (falta === null) return entro;
    return `${entro} · ${falta > 0 ? `te faltan ${duracionTexto(falta)}` : 'ya completaste tu jornada'}`;
  });

  /**
   * La linea del turno de hoy (06 a 20 h): los tramos esperados del horario
   * (dos si hay descanso) y la marca AHORA, en porcentajes del ancho.
   */
  readonly lineaTurno = computed(() => {
    const dia = this.miDia();
    const aMin = (rol: string) => {
      const v = dia?.asignaciones.find((a) => a.rol === rol)?.esperado;
      if (!v) return null;
      const [h, m] = v.split(':').map(Number);
      return (h ?? 0) * 60 + (m ?? 0);
    };
    const pos = (min: number) =>
      ((Math.min(Math.max(min, LINEA_DESDE), LINEA_HASTA) - LINEA_DESDE) /
        (LINEA_HASTA - LINEA_DESDE)) *
      100;
    const e1 = aMin('entrada_jornada');
    const s2 = aMin('salida_jornada');
    const s1 = aMin('salida_descanso');
    const e2 = aMin('entrada_descanso');
    const tramos: Array<{ izq: number; ancho: number }> = [];
    if (e1 !== null && s2 !== null && s2 > e1) {
      const partes =
        s1 !== null && e2 !== null && s1 > e1 && e2 < s2
          ? [
              [e1, s1],
              [e2, s2],
            ]
          : [[e1, s2]];
      for (const [a, b] of partes)
        tramos.push({ izq: pos(a!), ancho: Math.max(0, pos(b!) - pos(a!)) });
    }
    const ahora = this.ahora();
    const minAhora = ahora.getHours() * 60 + ahora.getMinutes();
    return {
      tramos,
      ahora: minAhora >= LINEA_DESDE && minAhora <= LINEA_HASTA ? pos(minAhora) : null,
      rango: dia ? this.rangoEsperado(dia) : null,
      horas: dia ? this.horasEsperadas(dia) : null,
    };
  });

  /**
   * Ficha de un dia de la semana. El nombre viene en tres largos y la ficha
   * muestra el que entra (nunca cortado): "Viernes 16", "Vie 16"; hoy,
   * "Hoy · Viernes 16", "Hoy · Vie 16" o "Hoy". Libre, feriado y permiso se
   * distinguen entre si y de un dia con turno.
   */
  fichaDia(d: DiaReporteDto): {
    largo: string;
    medio: string;
    corto: string;
    valor: string;
    tipo: 'hoy' | 'libre' | 'feriado' | 'asueto' | 'permiso' | 'normal';
  } {
    const fecha = new Date(`${d.fecha}T12:00:00`);
    const largoDia = `${capitalizar(DIAS_SEMANA[fecha.getDay()] ?? '')} ${fecha.getDate()}`;
    const cortoDia = `${DIAS_CORTOS[fecha.getDay()]} ${fecha.getDate()}`;
    const esHoy = d.fecha === (this.hoy() ?? '');
    const n = esHoy
      ? { largo: `Hoy · ${largoDia}`, medio: `Hoy · ${cortoDia}`, corto: 'Hoy' }
      : { largo: largoDia, medio: cortoDia, corto: cortoDia };
    if (d.feriadoNombre) return { ...n, valor: 'Feriado', tipo: esHoy ? 'hoy' : 'feriado' };
    if (d.asueto?.diaCompleto) return { ...n, valor: 'Asueto', tipo: esHoy ? 'hoy' : 'asueto' };
    if (d.permiso) return { ...n, valor: 'Permiso', tipo: esHoy ? 'hoy' : 'permiso' };
    if (!d.laborable) return { ...n, valor: 'Libre', tipo: esHoy ? 'hoy' : 'libre' };
    return { ...n, valor: this.horasEsperadas(d) ?? 'Sin horario', tipo: esHoy ? 'hoy' : 'normal' };
  }

  formatoHms(ms: number): string {
    const total = Math.floor(ms / 1000);
    const dos = (n: number) => String(n).padStart(2, '0');
    return `${dos(Math.floor(total / 3600))}:${dos(Math.floor((total % 3600) / 60))}:${dos(total % 60)}`;
  }

  /** "08:30 – 18:30" con lo esperado del turno; null si no hay jornada. */
  private rangoEsperado(dia: DiaReporteDto): string | null {
    const entrada = dia.asignaciones.find((a) => a.rol === 'entrada_jornada')?.esperado;
    const salida = dia.asignaciones.find((a) => a.rol === 'salida_jornada')?.esperado;
    if (!entrada || !salida) return null;
    return `${entrada.slice(0, 5)} – ${salida.slice(0, 5)}`;
  }

  /** Horas de jornada esperada, sin contar el descanso marcado en el turno. */
  private horasEsperadas(dia: DiaReporteDto): string | null {
    const total = this.minutosEsperados(dia);
    if (total === null) return null;
    return total % 60 === 0 ? `${total / 60}h` : `${Math.floor(total / 60)}h ${total % 60}m`;
  }

  /** Los minutos de la jornada esperada, sin el descanso; null si no hay turno. */
  private minutosEsperados(dia: DiaReporteDto): number | null {
    const min = (rol: string) => {
      const v = dia.asignaciones.find((a) => a.rol === rol)?.esperado;
      if (!v) return null;
      const [h, m] = v.split(':').map(Number);
      return (h ?? 0) * 60 + (m ?? 0);
    };
    const e1 = min('entrada_jornada');
    const s2 = min('salida_jornada');
    if (e1 === null || s2 === null) return null;
    const s1 = min('salida_descanso');
    const e2 = min('entrada_descanso');
    const total = s2 - e1 - (s1 !== null && e2 !== null ? e2 - s1 : 0);
    return total > 0 ? total : null;
  }

  elegirFase(fase: FasePomodoro): void {
    this.pomo.elegirFase(fase);
  }

  /** "Sábado 26 de septiembre", arriba del reloj. */
  fechaSaludo(): string {
    const d = new Date();
    return capitalizar(`${DIAS_SEMANA[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`);
  }
}

/** 224 -> "3 h 44 min"; 40 -> "40 min"; 120 -> "2 h". */
function duracionTexto(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** 'HH:MM' de hoy -> timestamp en ms (null si no hay marca). */
function horaDeHoy(hhmm: string | null): number | null {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date();
  d.setHours(h ?? 0, m ?? 0, 0, 0);
  return d.getTime();
}
