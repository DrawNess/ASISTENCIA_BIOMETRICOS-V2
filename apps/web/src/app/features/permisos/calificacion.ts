import { Component, computed, input, model } from '@angular/core';
import { estiloTipo } from './permiso-vista';

/** Lo que RRHH elige al calificar un permiso (ADR-063), con lo que significa para la persona. */
const OPCIONES = [
  { value: 'permiso_goce', label: 'Con goce de haber', linea: 'No descuenta sueldo ni vacaciones' },
  { value: 'permiso_sin_goce', label: 'Sin goce de haber', linea: 'Se descuenta del sueldo' },
  { value: 'licencia_medica', label: 'Licencia médica', linea: 'Con su respaldo médico' },
  { value: 'a_cuenta_vacacion', label: 'A cuenta de vacación', linea: 'Se descuenta de sus vacaciones' },
  { value: 'compensacion', label: 'Compensación', linea: 'Por un buen trabajo: no descuenta sueldo ni vacaciones' },
  { value: 'otro', label: 'Otro', linea: 'No descuenta vacaciones' },
] as const;

const PISTA: Record<string, string> = { salud: 'salud', tramite: 'un trámite', familiar: 'algo familiar', personal: 'algo personal' };

/**
 * RRHH califica el permiso al aprobarlo (ADR-063): la persona pide "permiso" y
 * RRHH decide si es con goce, sin goce, licencia medica o a cuenta de
 * vacacion. Se usa en la confirmacion de "Aprobar" del detalle y de la bandeja.
 */
@Component({
  selector: 'app-calificacion',
  template: `
    <fieldset class="flex flex-col gap-2">
      <legend class="mb-1 text-sm font-semibold">
        ¿Cómo queda este permiso?
        @if (requerida()) {
          <span class="text-gx-danger">(obligatorio)</span>
        }
      </legend>
      @if (pistaTexto(); as t) {
        <p class="text-gx-muted m-0 text-xs">Lo marcó como {{ t }}.</p>
      }
      <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
        @for (o of opciones(); track o.value) {
          <label
            class="flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 transition"
            [class]="valor() === o.value ? 'border-gx-primary bg-gx-active' : 'border-gx-border-soft hover:border-gx-primary'"
          >
            <input type="radio" class="mt-1" name="calificacion" [value]="o.value" [checked]="valor() === o.value" (change)="valor.set(o.value)" />
            <span class="flex flex-col">
              <b [style.color]="color(o.value)">{{ o.label }}</b>
              <span class="text-gx-muted text-xs">{{ o.linea }}</span>
            </span>
          </label>
        }
      </div>
    </fieldset>
  `,
})
export class Calificacion {
  /** El tipo elegido; null si todavia no se eligio. */
  readonly valor = model<string | null>(null);
  readonly pista = input<string | null>(null);
  /** Un permiso sin calificar no se aprueba sin elegir. */
  readonly requerida = input(false);
  /** Un permiso de medio día o por horas no va a cuenta de vacación: las vacaciones van por días completos (2026-11-18). */
  readonly fraccion = input(false);

  readonly opciones = computed(() => (this.fraccion() ? OPCIONES.filter((o) => o.value !== 'a_cuenta_vacacion') : OPCIONES));
  readonly pistaTexto = computed(() => {
    const p = this.pista();
    return p ? (PISTA[p] ?? p) : null;
  });

  color(tipo: string): string {
    return estiloTipo(tipo).color;
  }
}

/** Si la aprobacion que se va a hacer es la final de RRHH (mismo criterio que la API). */
export function esAprobacionFinal(p: {
  estado: string;
  aprobadorUsuarioIds?: number[] | null;
  vistoBueno?: 'pendiente' | 'dado' | 'negado' | null;
}): boolean {
  // Esperando el visto bueno de la sede (ADR-097) todavia no es la aprobacion de nadie.
  if (p.estado === 'solicitado' && p.vistoBueno === 'pendiente') return false;
  return p.estado === 'aprobado_jefe' || (p.aprobadorUsuarioIds?.length ?? 1) === 0;
}
