import { Component, computed, input } from '@angular/core';
import type { EstadoPermiso, EtapaRechazo } from './permiso-modelo';

export interface Paso {
  etiqueta: string;
  estado: 'hecho' | 'actual' | 'pendiente' | 'cortado';
  icono: string;
}

/**
 * Los pasos reales de una solicitud (Enviado, Visto bueno, Jefe, RR.HH.,
 * Firmas, Registro), segun su estado. Sin jefe de área la etapa 1 no existe;
 * sin visto bueno (su cargo no lo pide, ADR-097) tampoco ese paso; cancelada,
 * el camino termina ahí. RR.HH. confirma, el solicitante envía la hoja
 * firmada y RR.HH. la registra (ADR-100); lo registrado antes de eso tiene un
 * solo paso de RR.HH. La usan este componente y las filas de la lista.
 */
export function pasosPermiso(
  estado: EstadoPermiso,
  etapaRechazo: EtapaRechazo | null,
  tieneJefe: boolean,
  vistoBueno: 'pendiente' | 'dado' | 'negado' | null = null,
  confirmado = false,
  hoja = false,
): Paso[] {
  const enviado: Paso = { etiqueta: 'Enviado', estado: 'hecho', icono: 'pi-check' };

  if (estado === 'cancelado') {
    return [enviado, { etiqueta: 'Cancelado', estado: 'cortado', icono: 'pi-ban' }];
  }

  const rechVisto = estado === 'rechazado' && etapaRechazo === 'visto_bueno';
  const rechJefe = estado === 'rechazado' && etapaRechazo === 'jefe';
  const rechRrhh = estado === 'rechazado' && etapaRechazo === 'rrhh';
  const pasoJefe = estado === 'aprobado_jefe' || estado === 'aprobado';
  // Mientras espera el visto bueno, ni el jefe ni RRHH la ven todavia.
  const enVisto = (vistoBueno === 'pendiente' && estado === 'solicitado') || rechVisto;
  const pasos: Paso[] = [enviado];

  if (vistoBueno !== null || rechVisto) {
    pasos.push({
      // Corto, como en la hoja ("Vo. Bo."): con la confirmacion y la hoja son hasta seis pasos.
      etiqueta: 'Vo. Bo.',
      estado: rechVisto ? 'cortado' : enVisto ? 'actual' : 'hecho',
      icono: rechVisto ? 'pi-times' : enVisto ? 'pi-clock' : 'pi-check',
    });
  }

  if (tieneJefe) {
    pasos.push({
      etiqueta: 'Jefe',
      estado: rechJefe ? 'cortado' : pasoJefe ? 'hecho' : enVisto ? 'pendiente' : 'actual',
      icono: rechJefe ? 'pi-times' : pasoJefe ? 'pi-check' : 'pi-clock',
    });
  }

  // Registrado antes de la confirmacion (ADR-100): un solo paso de RR.HH.
  if (estado === 'aprobado' && !confirmado) {
    pasos.push({ etiqueta: 'Registro', estado: 'hecho', icono: 'pi-check' });
    return pasos;
  }

  // Con el permiso cortado en la etapa 1, RRHH ya no llega a verlo.
  const rechConfirmar = rechRrhh && !confirmado;
  pasos.push({
    etiqueta: 'RR.HH.',
    estado: rechConfirmar
      ? 'cortado'
      : confirmado
        ? 'hecho'
        : rechJefe || enVisto
          ? 'pendiente'
          : pasoJefe || (!tieneJefe && estado === 'solicitado')
            ? 'actual'
            : 'pendiente',
    icono: rechConfirmar ? 'pi-times' : confirmado ? 'pi-check' : 'pi-clock',
  });
  // La hoja firmada que envia el solicitante; registrada con la de papel, tambien esta.
  const firmada = hoja || estado === 'aprobado';
  pasos.push({
    etiqueta: 'Firmas',
    estado: firmada ? 'hecho' : confirmado && estado === 'aprobado_jefe' ? 'actual' : 'pendiente',
    icono: firmada ? 'pi-check' : 'pi-clock',
  });
  const rechRegistro = rechRrhh && confirmado;
  pasos.push({
    etiqueta: 'Registro',
    estado: rechRegistro ? 'cortado' : estado === 'aprobado' ? 'hecho' : hoja && estado === 'aprobado_jefe' ? 'actual' : 'pendiente',
    icono: rechRegistro ? 'pi-times' : estado === 'aprobado' ? 'pi-check' : 'pi-clock',
  });
  return pasos;
}

/**
 * El camino de la solicitud en chico, para verlo de un vistazo en las listas:
 * dónde está parada y cuánto le falta. La página del permiso muestra lo mismo
 * en grande con fechas y nombres.
 *
 * Sin jefe de área la etapa 1 no existe y el camino tiene un escalón menos:
 * se dibuja tal cual, para no prometer una revisión que no va a pasar.
 */
@Component({
  selector: 'app-permiso-camino',
  template: `
    <div class="flex items-start" [attr.aria-label]="resumen()">
      @for (p of pasos(); track p.etiqueta; let i = $index) {
        @if (i > 0) {
          <!-- mt-3 deja el tramo a la altura del centro del punto (size-6) -->
          <span
            class="mt-3 w-5 shrink-0 border-t-2 sm:w-7"
            [class.border-gx-success]="p.estado === 'hecho' || p.estado === 'cortado'"
            [class.border-gx-warn]="p.estado === 'actual'"
            [class.border-gx-border]="p.estado === 'pendiente'"
            [class.border-dashed]="p.estado === 'pendiente'"
          ></span>
        }
        <span class="flex flex-col items-center gap-1">
          <span
            class="flex size-6 items-center justify-center rounded-full border-2 text-[0.6rem] leading-none"
            [class]="clasesPunto(p)"
          >
            <i class="pi {{ p.icono }} text-[0.6rem]"></i>
          </span>
          <span
            class="text-[0.58rem] leading-none font-semibold tracking-wide whitespace-nowrap uppercase"
            [class.text-gx-muted]="p.estado === 'pendiente'"
            [class.text-gx-heading]="p.estado !== 'pendiente'"
          >
            {{ p.etiqueta }}
          </span>
        </span>
      }
    </div>
  `,
})
export class PermisoCamino {
  readonly estado = input.required<EstadoPermiso>();
  readonly etapaRechazo = input<EtapaRechazo | null>(null);
  /** Si el área del empleado tiene jefe; si no, el camino salta esa etapa. */
  readonly tieneJefe = input(false);
  /** Si lleva visto bueno de la sede (ADR-097) y en qué va. */
  readonly vistoBueno = input<'pendiente' | 'dado' | 'negado' | null>(null);
  /** RR.HH. ya lo confirmó y si llegó la hoja firmada (ADR-100). */
  readonly confirmado = input(false);
  readonly hoja = input(false);

  readonly pasos = computed<Paso[]>(() =>
    pasosPermiso(this.estado(), this.etapaRechazo(), this.tieneJefe(), this.vistoBueno(), this.confirmado(), this.hoja()),
  );

  /** Texto para lectores de pantalla: el diagrama solo no alcanza. */
  readonly resumen = computed(() => {
    const actual = this.pasos().find((p) => p.estado === 'actual');
    if (actual) return `Esperando a ${actual.etiqueta}`;
    const cortado = this.pasos().find((p) => p.estado === 'cortado');
    if (cortado) return cortado.etiqueta;
    return 'Aprobado';
  });

  clasesPunto(p: Paso): string {
    if (p.estado === 'hecho') return 'border-gx-success bg-gx-success text-white';
    if (p.estado === 'actual') return 'border-gx-warn bg-gx-warn animate-pulse text-white';
    if (p.estado === 'cortado') return 'border-gx-danger bg-gx-danger text-white';
    // Pendiente: hueco y con borde punteado, para que se lea "todavia no"
    return 'border-gx-border border-dashed text-gx-muted bg-transparent';
  }
}
