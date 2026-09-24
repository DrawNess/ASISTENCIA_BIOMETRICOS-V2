import { Injectable, signal } from '@angular/core';

/**
 * La pestana activa de Configuracion, compartida: asi los pasos del
 * organigrama (Areas → Cargos → Organigrama) pueden mandarse al siguiente.
 */
@Injectable({ providedIn: 'root' })
export class ConfiguracionTabs {
  readonly activa = signal<string>('empresa');

  ir(pestana: string | number | undefined): void {
    this.activa.set(pestana === undefined ? 'empresa' : String(pestana));
  }
}
