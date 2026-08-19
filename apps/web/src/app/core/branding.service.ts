import { Injectable, computed, inject, signal } from '@angular/core';
import { ApiService } from './api.service';

export interface Marca {
  nombre: string;
  /** Logo completo para la barra superior. */
  logo: string | null;
  /** Isotipo cuadrado para el menu lateral. */
  isotipo: string | null;
}

/** Imagenes de marca de la empresa, cargadas una vez por sesion. */
@Injectable({ providedIn: 'root' })
export class BrandingService {
  private readonly api = inject(ApiService);
  private readonly marca = signal<Marca | null>(null);

  /** Si la empresa no cargo la suya, se usa la que viene con la app. */
  readonly logo = computed(() => this.marca()?.logo || '/logo-gemmatex.png');
  readonly isotipo = computed(() => this.marca()?.isotipo || this.marca()?.logo || '/logo-gemmatex.png');
  readonly nombre = computed(() => this.marca()?.nombre ?? '');

  async cargar(): Promise<void> {
    try {
      this.marca.set(await this.api.get<Marca>('/empresa/branding'));
    } catch {
      // sin marca propia: se queda con la de la app
    }
  }

  /** Tras guardar en Configuracion, refresca sin recargar la pagina. */
  aplicar(marca: Marca): void {
    this.marca.set(marca);
  }
}
