import { Component, computed, input, model } from '@angular/core';
import { CENTRADO, estiloEncuadre, type Encuadre } from './formato-anuncio';

/**
 * Encuadrar una foto en el marco 16:9 de las tarjetas (o en el círculo de la
 * foto de perfil, con `cuadrado`): se arrastra la foto (o se usan las flechas)
 * para elegir que parte se ve, y el control de abajo la acerca. Lo que se ve
 * aca es exactamente lo que se ve en el tablon.
 */
@Component({
  selector: 'app-encuadre-foto',
  template: `
    <div
      class="bg-gx-navy focus-visible:ring-gx-primary/50 relative w-full cursor-grab touch-none overflow-hidden outline-none select-none focus-visible:ring-4 active:cursor-grabbing"
      [class.aspect-video]="!cuadrado()"
      [class.aspect-square]="cuadrado()"
      [class.rounded-xl]="!cuadrado()"
      [class.rounded-full]="cuadrado()"
      [class.mx-auto]="cuadrado()"
      [class.max-w-80]="cuadrado()"
      tabindex="0"
      role="application"
      aria-label="Encuadre de la foto. Arrastra la foto o usa las flechas para moverla, y más o menos para acercarla."
      (pointerdown)="empezar($event)"
      (pointermove)="mover($event)"
      (pointerup)="soltar($event)"
      (pointercancel)="soltar($event)"
      (keydown)="teclas($event)"
    >
      <img [src]="src()" alt="" draggable="false" class="pointer-events-none absolute inset-0 h-full w-full" [style]="estilo()" />
      <!-- Guias de tercios, como en la camara del celular -->
      <span class="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
        @for (i of guias; track i) {
          <span class="border border-white/20"></span>
        }
      </span>
      <span class="pointer-events-none absolute bottom-2 rounded-full bg-black/55 px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-white" [class]="cuadrado() ? 'bottom-6 left-1/2 -translate-x-1/2' : 'left-2'">
        <i class="pi pi-arrows-alt mr-1 text-[0.7rem]"></i>Arrastra para encuadrar
      </span>
    </div>
    <div class="mt-3 flex items-center gap-3">
      <i class="pi pi-search-minus text-gx-muted"></i>
      <input
        type="range"
        min="1"
        max="3"
        step="0.05"
        class="accent-gx-primary min-w-0 flex-1 cursor-pointer"
        aria-label="Acercar la foto"
        [value]="valor().zoom"
        (input)="cambiarZoom($event)"
      />
      <i class="pi pi-search-plus text-gx-muted"></i>
      <button type="button" class="text-gx-primary hover:bg-gx-active cursor-pointer rounded-lg px-2.5 py-1 text-sm font-semibold transition" (click)="valor.set(centrado)">
        Centrar
      </button>
    </div>
  `,
})
export class EncuadreFoto {
  readonly src = input.required<string>();
  /** Para la foto de perfil (2026-10-19): el marco es un círculo, como se ve en la barra y el muro. */
  readonly cuadrado = input(false);
  readonly valor = model<Encuadre>(CENTRADO);
  readonly centrado = CENTRADO;
  readonly guias = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  readonly estilo = computed(() => estiloEncuadre(this.valor()));

  private arrastre: { px: number; py: number; inicio: Encuadre; ancho: number; alto: number } | null = null;

  empezar(e: PointerEvent): void {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const r = el.getBoundingClientRect();
    this.arrastre = { px: e.clientX, py: e.clientY, inicio: this.valor(), ancho: r.width, alto: r.height };
  }

  mover(e: PointerEvent): void {
    const a = this.arrastre;
    if (!a) return;
    // Mover la foto hacia la derecha muestra lo que estaba a la izquierda: el punto baja.
    const dx = ((e.clientX - a.px) / a.ancho) * 100;
    const dy = ((e.clientY - a.py) / a.alto) * 100;
    this.valor.set({ ...a.inicio, x: acotar(a.inicio.x - dx, 0, 100), y: acotar(a.inicio.y - dy, 0, 100) });
  }

  soltar(e: PointerEvent): void {
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    this.arrastre = null;
  }

  teclas(e: KeyboardEvent): void {
    const paso = e.shiftKey ? 10 : 2;
    const v = this.valor();
    const nuevo: Record<string, Encuadre> = {
      ArrowLeft: { ...v, x: acotar(v.x + paso, 0, 100) },
      ArrowRight: { ...v, x: acotar(v.x - paso, 0, 100) },
      ArrowUp: { ...v, y: acotar(v.y + paso, 0, 100) },
      ArrowDown: { ...v, y: acotar(v.y - paso, 0, 100) },
      '+': { ...v, zoom: acotar(v.zoom + 0.1, 1, 3) },
      '-': { ...v, zoom: acotar(v.zoom - 0.1, 1, 3) },
    };
    const n = nuevo[e.key];
    if (!n) return;
    e.preventDefault();
    this.valor.set(n);
  }

  cambiarZoom(e: Event): void {
    this.valor.set({ ...this.valor(), zoom: acotar(Number((e.target as HTMLInputElement).value), 1, 3) });
  }
}

function acotar(v: number, min: number, max: number): number {
  return Math.round(Math.min(max, Math.max(min, v)) * 10) / 10;
}
