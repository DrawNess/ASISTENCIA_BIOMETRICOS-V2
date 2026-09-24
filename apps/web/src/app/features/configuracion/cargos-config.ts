import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { ApiService } from '../../core/api.service';

/**
 * Catalogo de cargos de la empresa. Es lo que se ofrece al cargar la ficha
 * y en la plantilla de importacion, para que "Vendedor" y "Asesor comercial"
 * no terminen siendo dos cargos distintos en el reporte de brecha salarial.
 */
@Component({
  selector: 'app-cargos-config',
  imports: [FormsModule, ButtonModule, InputTextModule, TextareaModule],
  template: `
    <div class="mb-4 flex flex-wrap items-end justify-between gap-3">
      <p class="text-gx-muted max-w-2xl text-sm">
        Los cargos tal como figuran en el organigrama. En la ficha de cada persona y en la plantilla
        de importacion se eligen de esta lista, asi los reportes agrupan bien.
      </p>
      <p-button
        label="Guardar cambios"
        icon="pi pi-check"
        [disabled]="!cambiado() || guardando()"
        [loading]="guardando()"
        (onClick)="guardar()"
      />
    </div>

    <div class="grid gap-4 lg:grid-cols-[1fr_22rem]">
      <div class="gx-card p-0! overflow-hidden">
        @if (cargando()) {
          <div class="text-gx-muted py-10 text-center text-sm">Cargando...</div>
        } @else if (lista().length === 0) {
          <div class="text-gx-muted px-4 py-10 text-center text-sm">
            Todavia no hay cargos. Agregalos de a uno o pega la lista completa.
          </div>
        } @else {
          <ol class="divide-gx-border-soft divide-y">
            @for (c of lista(); track $index) {
              <li class="flex items-center gap-3 px-4 py-2 text-sm">
                <span class="text-gx-muted w-6 text-right text-xs tabular-nums">{{ $index + 1 }}</span>
                <span class="flex-1">{{ c }}</span>
                <p-button icon="pi pi-times" size="small" severity="danger" [text]="true" [rounded]="true" (onClick)="quitar($index)" />
              </li>
            }
          </ol>
        }
      </div>

      <div class="flex flex-col gap-4">
        <div class="gx-card">
          <div class="text-gx-muted mb-1.5 text-xs font-semibold">Agregar un cargo</div>
          <div class="flex gap-2">
            <input
              pInputText
              class="flex-1"
              placeholder="Ej: Asesor comercial mostrador"
              [ngModel]="nuevo()"
              (ngModelChange)="nuevo.set($event)"
              (keyup.enter)="agregar()"
            />
            <p-button icon="pi pi-plus" [disabled]="!nuevo().trim()" (onClick)="agregar()" />
          </div>
        </div>
        <div class="gx-card">
          <div class="text-gx-muted mb-1.5 text-xs font-semibold">Pegar varios (uno por linea)</div>
          <textarea
            pTextarea
            rows="6"
            class="w-full"
            placeholder="Gerente General&#10;Jefe de Operaciones&#10;Encargado de Almacen"
            [ngModel]="varios()"
            (ngModelChange)="varios.set($event)"
          ></textarea>
          <div class="mt-2 flex justify-end">
            <p-button label="Agregar todos" size="small" [outlined]="true" [disabled]="!varios().trim()" (onClick)="agregarVarios()" />
          </div>
        </div>
      </div>
    </div>
  `,
})
export class CargosConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly lista = signal<string[]>([]);
  readonly cargando = signal(true);
  readonly guardando = signal(false);
  readonly cambiado = signal(false);
  readonly nuevo = signal('');
  readonly varios = signal('');

  async ngOnInit(): Promise<void> {
    try {
      this.lista.set(await this.api.get<string[]>('/cargos'));
    } finally {
      this.cargando.set(false);
    }
  }

  agregar(): void {
    const c = this.nuevo().trim();
    if (!c) return;
    this.sumar([c]);
    this.nuevo.set('');
  }

  agregarVarios(): void {
    this.sumar(this.varios().split('\n'));
    this.varios.set('');
  }

  quitar(i: number): void {
    this.lista.update((l) => l.filter((_, idx) => idx !== i));
    this.cambiado.set(true);
  }

  private sumar(nuevos: string[]): void {
    const actuales = new Set(this.lista().map((c) => c.toLowerCase()));
    const limpios = nuevos
      .map((c) => c.trim())
      .filter((c) => c && !actuales.has(c.toLowerCase()) && actuales.add(c.toLowerCase()));
    if (limpios.length === 0) return;
    this.lista.update((l) => [...l, ...limpios]);
    this.cambiado.set(true);
  }

  async guardar(): Promise<void> {
    this.guardando.set(true);
    try {
      this.lista.set(await this.api.put<string[]>('/config/cargos', { lista: this.lista() }));
      this.cambiado.set(false);
      this.toast.add({ severity: 'success', summary: 'Cargos guardados' });
    } catch (e) {
      const msg = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg ?? 'No se pudo guardar' });
    } finally {
      this.guardando.set(false);
    }
  }
}
