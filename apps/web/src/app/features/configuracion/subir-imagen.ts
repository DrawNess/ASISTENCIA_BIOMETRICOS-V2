import { Component, computed, input, output, signal } from '@angular/core';
import { ButtonModule } from 'primeng/button';

const TIPOS = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'];
const MAX_BYTES = 300 * 1024;

/**
 * Caja para cargar una imagen arrastrandola (o eligiendola). Devuelve la
 * imagen como data URL, lista para guardar.
 */
@Component({
  selector: 'app-subir-imagen',
  imports: [ButtonModule],
  template: `
    <div class="flex flex-col gap-2">
      <div>
        <span class="text-gx-ink text-sm font-semibold">{{ titulo() }}</span>
        @if (ayuda()) {
          <p class="text-gx-muted text-xs">{{ ayuda() }}</p>
        }
      </div>

      <div
        class="relative flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-4 text-center transition"
        [class.border-gx-primary]="encima()"
        [class.bg-gx-active]="encima()"
        [class.border-gx-border]="!encima()"
        (dragover)="alArrastrar($event)"
        (dragleave)="encima.set(false)"
        (drop)="alSoltar($event)"
        (click)="archivo.click()"
      >
        @if (valor()) {
          <img [src]="valor()" alt="" class="max-h-20 max-w-full object-contain" />
          <span class="text-gx-muted text-xs">Arrastra otra imagen para reemplazarla</span>
        } @else {
          <span class="text-gx-muted text-sm">Arrastra la imagen aqui</span>
          <span class="text-gx-muted text-xs">o hace clic para elegirla</span>
        }
      </div>

      @if (error()) {
        <p class="text-gx-danger text-xs font-semibold">{{ error() }}</p>
      }

      <div class="flex items-center justify-between gap-2">
        <span class="text-gx-muted text-[0.68rem]">PNG, JPG, SVG o WebP · hasta 300 KB</span>
        @if (valor()) {
          <p-button
            label="Quitar"
            icon="pi pi-trash"
            size="small"
            severity="danger"
            [text]="true"
            (onClick)="quitar($event)"
          />
        }
      </div>

      <input
        #archivo
        type="file"
        class="hidden"
        accept="image/png,image/jpeg,image/svg+xml,image/webp"
        (change)="alElegir($event)"
      />
    </div>
  `,
})
export class SubirImagen {
  readonly titulo = input('Imagen');
  readonly ayuda = input('');
  readonly valor = input<string | null>(null);
  readonly cambio = output<string | null>();

  readonly encima = signal(false);
  readonly error = signal('');

  protected readonly tipos = computed(() => TIPOS.join(','));

  alArrastrar(e: DragEvent): void {
    e.preventDefault();
    this.encima.set(true);
  }

  alSoltar(e: DragEvent): void {
    e.preventDefault();
    this.encima.set(false);
    const archivo = e.dataTransfer?.files?.[0];
    if (archivo) void this.leer(archivo);
  }

  alElegir(e: Event): void {
    const archivo = (e.target as HTMLInputElement).files?.[0];
    if (archivo) void this.leer(archivo);
  }

  quitar(e: Event): void {
    e.stopPropagation(); // el clic no debe abrir el selector de archivos
    this.error.set('');
    this.cambio.emit(null);
  }

  private async leer(archivo: File): Promise<void> {
    this.error.set('');
    if (!TIPOS.includes(archivo.type)) {
      this.error.set('Ese formato no sirve. Usa PNG, JPG, SVG o WebP.');
      return;
    }
    if (archivo.size > MAX_BYTES) {
      const kb = Math.round(archivo.size / 1024);
      this.error.set(`La imagen pesa ${kb} KB y el maximo es 300 KB.`);
      return;
    }
    const lector = new FileReader();
    lector.onload = () => this.cambio.emit(String(lector.result));
    lector.onerror = () => this.error.set('No se pudo leer el archivo.');
    lector.readAsDataURL(archivo);
  }
}
