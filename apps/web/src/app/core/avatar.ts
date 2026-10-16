import { Component, computed, input, linkedSignal } from '@angular/core';

/** Colores de las iniciales cuando no hay foto: siempre el mismo para la misma persona. */
const PALETA = ['#0b4db5', '#29a8e0', '#21b0a0', '#c98a00', '#e0782f', '#3fa34d', '#6a3fd1', '#d1435b'];

/**
 * Una persona tal como llega de la API: con la foto plana (`fotoUrl`) o
 * anidada como la trae Prisma (`ficha.fotoUrl` de un empleado o
 * `empleado.ficha.fotoUrl` de un usuario).
 */
export interface ConFoto {
  fotoUrl?: string | null;
  ficha?: { fotoUrl?: string | null } | null;
  empleado?: { ficha?: { fotoUrl?: string | null } | null } | null;
}

/** La foto de perfil de una persona, venga como venga; null si no tiene. */
export function fotoDe(x: ConFoto | null | undefined): string | null {
  return x?.fotoUrl ?? x?.ficha?.fotoUrl ?? x?.empleado?.ficha?.fotoUrl ?? null;
}

/** Dos iniciales del nombre (o del email). */
export function inicialesDe(nombre: string): string {
  return (
    nombre
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || '?'
  );
}

export function colorDePersona(nombre: string): string {
  let h = 0;
  for (const c of nombre) h = (h * 31 + c.charCodeAt(0)) | 0;
  return PALETA[Math.abs(h) % PALETA.length]!;
}

/**
 * El circulo de una persona (2026-10-16): su foto de perfil si la tiene, y si
 * no (o si no carga) sus iniciales sobre un color. `fondo` y `tinta` cambian
 * el color de las iniciales (por ejemplo, el del area en el organigrama).
 */
@Component({
  selector: 'app-avatar',
  template: `
    @if (conFoto()) {
      <img [src]="fotoUrl()" [alt]="nombre()" draggable="false" (error)="fallo.set(true)" />
    } @else {
      {{ iniciales() }}
    }
  `,
  host: {
    class: 'gx-avatar',
    '[style.width.px]': 'tam()',
    '[style.height.px]': 'tam()',
    '[style.font-size.px]': 'tam() * 0.38',
    '[style.background]': 'conFoto() ? null : (fondo() ?? colorDePersona(nombre()))',
    '[style.color]': 'tinta()',
    '[attr.aria-hidden]': 'true',
  },
})
export class Avatar {
  readonly nombre = input.required<string>();
  readonly fotoUrl = input<string | null | undefined>(null);
  readonly tam = input(32);
  readonly fondo = input<string | null | undefined>(null);
  readonly tinta = input<string | null | undefined>(null);

  /** La foto no cargo (borrada, sin permiso): se vuelve a probar si cambia la URL. */
  readonly fallo = linkedSignal({ source: this.fotoUrl, computation: () => false });
  readonly conFoto = computed(() => !!this.fotoUrl() && !this.fallo());
  readonly iniciales = computed(() => inicialesDe(this.nombre()));
  readonly colorDePersona = colorDePersona;
}
