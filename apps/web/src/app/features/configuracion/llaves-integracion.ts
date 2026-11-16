import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { CheckboxModule } from 'primeng/checkbox';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { ApiService } from '../../core/api.service';

interface AlcanceLlave {
  clave: string;
  label: string;
  descripcion: string;
}

interface LlaveDto {
  id: number;
  nombre: string;
  clave: string;
  alcances: string[];
  creada: string;
  creadaPor?: string | null;
  expira: string | null;
  revocada: string | null;
  ultimoUso: string | null;
  usos: number;
  estado: 'activa' | 'revocada' | 'vencida';
}

interface LlavesDto {
  alcances: AlcanceLlave[];
  pedidosPorMinuto: number;
  llaves: LlaveDto[];
}

interface Borrador {
  /** null = llave nueva; si no, se cambian los alcances de esa. */
  id: number | null;
  nombre: string;
  alcances: string[];
  dias: number | null;
}

/**
 * Configuracion → Integraciones: las llaves con las que el ERP lee la app
 * (ADR-118). El secreto se muestra una sola vez, al crearla.
 */
@Component({
  selector: 'app-llaves-integracion',
  imports: [DatePipe, FormsModule, ButtonModule, CheckboxModule, DialogModule, InputTextModule, SelectModule],
  template: `
    <section class="gx-card">
      <div class="flex flex-wrap items-center gap-3">
        <div class="min-w-0 flex-1">
          <h2>Llaves para que el ERP lea la app</h2>
          <p class="text-gx-muted mt-1 text-sm">
            Con una llave el ERP consulta la asistencia, los permisos y lo demás que elijas. Va en cada pedido, solo
            sirve para leer y no abre la web ni la app del celular. Si no hay ninguna, nadie de afuera lee nada.
          </p>
        </div>
        <p-button label="Crear llave" icon="pi pi-plus" (onClick)="nueva()" />
      </div>

      @if (datos(); as d) {
        @if (d.llaves.length) {
          <div class="mt-3 overflow-x-auto">
            <table class="w-full text-sm">
              <thead>
                <tr class="text-gx-muted border-gx-border-soft border-b text-xs">
                  <th class="py-2 pr-3 text-left">Llave</th>
                  <th class="py-2 pr-3 text-left">Puede leer</th>
                  <th class="py-2 pr-3 text-left">Último uso</th>
                  <th class="py-2 pr-3 text-left">Estado</th>
                  <th class="py-2"></th>
                </tr>
              </thead>
              <tbody>
                @for (l of d.llaves; track l.id) {
                  <tr class="border-gx-border-soft border-b align-top" [class.opacity-60]="l.estado !== 'activa'">
                    <td class="py-2 pr-3">
                      <div class="font-semibold">{{ l.nombre }}</div>
                      <div class="text-gx-muted font-mono text-xs">{{ l.clave }}</div>
                      <div class="text-gx-muted text-xs">
                        Creada el {{ l.creada | date: 'dd/MM/yyyy' }}{{ l.creadaPor ? ' por ' + l.creadaPor : '' }}
                      </div>
                    </td>
                    <td class="py-2 pr-3">{{ nombres(l.alcances) }}</td>
                    <td class="py-2 pr-3">
                      @if (l.ultimoUso) {
                        {{ l.ultimoUso | date: 'dd/MM/yyyy HH:mm' }}
                        <div class="text-gx-muted text-xs">{{ l.usos }} pedidos</div>
                      } @else {
                        <span class="text-gx-muted">Todavía no se usó</span>
                      }
                    </td>
                    <td class="py-2 pr-3">
                      @if (l.estado === 'activa') {
                        <span class="text-gx-success font-semibold">Activa</span>
                        @if (l.expira) {
                          <div class="text-gx-muted text-xs">Vence el {{ l.expira | date: 'dd/MM/yyyy' }}</div>
                        }
                      } @else if (l.estado === 'vencida') {
                        <span class="text-gx-warn font-semibold">Vencida</span>
                        <div class="text-gx-muted text-xs">El {{ l.expira | date: 'dd/MM/yyyy' }}</div>
                      } @else {
                        <span class="text-gx-muted font-semibold">Revocada</span>
                        <div class="text-gx-muted text-xs">El {{ l.revocada | date: 'dd/MM/yyyy HH:mm' }}</div>
                      }
                    </td>
                    <td class="py-2 text-right whitespace-nowrap">
                      @if (!l.revocada) {
                        <p-button label="Cambiar lo que lee" size="small" [text]="true" (onClick)="editar(l)" />
                        <p-button label="Revocar" size="small" severity="danger" [text]="true" (onClick)="revocar(l)" />
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <p class="text-gx-muted mt-2 text-xs">
            Cada llave puede hacer hasta {{ d.pedidosPorMinuto }} pedidos por minuto. El secreto no se guarda: si se
            pierde, revoca la llave y crea otra.
          </p>
        } @else {
          <p class="text-gx-muted mt-3 text-sm">No hay ninguna llave.</p>
        }
      }
    </section>

    <p-dialog
      [header]="borrador()?.id ? 'Cambiar lo que lee la llave' : 'Crear llave'"
      [visible]="borrador() !== null"
      (visibleChange)="!$event && borrador.set(null)"
      [modal]="true"
      [style]="{ width: '34rem', maxWidth: '95vw' }"
      [draggable]="false"
    >
      @if (borrador(); as b) {
        <div class="flex flex-col gap-3">
          @if (b.id === null) {
            <label class="flex flex-col gap-1">
              <span class="text-gx-muted text-xs font-semibold">Nombre</span>
              <input pInputText [ngModel]="b.nombre" (ngModelChange)="poner('nombre', $event)" placeholder="Ej: ERP de pruebas" maxlength="80" />
            </label>
          }
          <div class="flex flex-col gap-2">
            <span class="text-gx-muted text-xs font-semibold">Qué puede leer</span>
            @for (a of datos()?.alcances ?? []; track a.clave) {
              <label class="flex cursor-pointer items-start gap-2">
                <p-checkbox [binary]="true" [ngModel]="b.alcances.includes(a.clave)" (ngModelChange)="marcar(a.clave, $event)" />
                <span>
                  <span class="text-sm font-semibold">{{ a.label }}</span>
                  <span class="text-gx-muted block text-xs">{{ a.descripcion }}</span>
                </span>
              </label>
            }
          </div>
          @if (b.id === null) {
            <label class="flex flex-col gap-1">
              <span class="text-gx-muted text-xs font-semibold">Vigencia</span>
              <p-select appendTo="body" [options]="vigencias" optionLabel="label" optionValue="dias" [ngModel]="b.dias" (ngModelChange)="poner('dias', $event)" styleClass="w-full" />
            </label>
          }
        </div>
      }
      <ng-template #footer>
        <p-button label="Cancelar" severity="secondary" [text]="true" (onClick)="borrador.set(null)" />
        <p-button
          [label]="borrador()?.id ? 'Guardar' : 'Crear llave'"
          icon="pi pi-check"
          [disabled]="!puedeGuardar() || guardando()"
          [loading]="guardando()"
          (onClick)="guardar()"
        />
      </ng-template>
    </p-dialog>

    <p-dialog
      header="Llave creada"
      [visible]="recien() !== null"
      (visibleChange)="!$event && recien.set(null)"
      [modal]="true"
      [closable]="false"
      [style]="{ width: '36rem', maxWidth: '95vw' }"
      [draggable]="false"
    >
      @if (recien(); as r) {
        <div class="flex flex-col gap-3">
          <p class="text-gx-warn text-sm font-semibold">
            Copia el secreto ahora y ponlo en el ERP. Es la única vez que se muestra.
          </p>
          <div class="flex flex-col gap-1">
            <span class="text-gx-muted text-xs font-semibold">Clave</span>
            <div class="flex items-center gap-2">
              <code class="bg-gx-surface-soft min-w-0 flex-1 rounded px-2 py-1.5 text-xs break-all">{{ r.clave }}</code>
              <p-button label="Copiar" size="small" severity="secondary" [outlined]="true" (onClick)="copiar(r.clave, 'Clave copiada')" />
            </div>
          </div>
          <div class="flex flex-col gap-1">
            <span class="text-gx-muted text-xs font-semibold">Secreto</span>
            <div class="flex items-center gap-2">
              <code class="bg-gx-surface-soft min-w-0 flex-1 rounded px-2 py-1.5 text-xs break-all">{{ r.secreto }}</code>
              <p-button label="Copiar" size="small" severity="secondary" [outlined]="true" (onClick)="copiar(r.secreto, 'Secreto copiado')" />
            </div>
          </div>
          <p class="text-gx-muted text-xs">
            El ERP manda en cada pedido la cabecera <code>Authorization: token clave:secreto</code> a las rutas que
            empiezan con <code>/api/v1/integracion/</code>.
          </p>
        </div>
      }
      <ng-template #footer>
        <p-button label="Ya lo guardé" icon="pi pi-check" (onClick)="recien.set(null)" />
      </ng-template>
    </p-dialog>
  `,
})
export class LlavesIntegracion implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);

  readonly datos = signal<LlavesDto | null>(null);
  readonly borrador = signal<Borrador | null>(null);
  readonly guardando = signal(false);
  /** La llave recien creada, con su secreto: vive solo mientras el dialogo esta abierto. */
  readonly recien = signal<{ clave: string; secreto: string } | null>(null);

  readonly vigencias = [
    { label: 'No vence', dias: null },
    { label: '90 días', dias: 90 },
    { label: '1 año', dias: 365 },
  ];

  readonly puedeGuardar = computed(() => {
    const b = this.borrador();
    return !!b && b.alcances.length > 0 && (b.id !== null || b.nombre.trim().length >= 3);
  });

  ngOnInit(): void {
    void this.cargar();
  }

  private async cargar(): Promise<void> {
    try {
      this.datos.set(await this.api.get<LlavesDto>('/integraciones/llaves'));
    } catch {
      this.datos.set(null);
    }
  }

  nombres(alcances: string[]): string {
    const catalogo = this.datos()?.alcances ?? [];
    return alcances.map((a) => catalogo.find((c) => c.clave === a)?.label ?? a).join(', ');
  }

  nueva(): void {
    this.borrador.set({ id: null, nombre: '', alcances: [], dias: null });
  }

  editar(l: LlaveDto): void {
    this.borrador.set({ id: l.id, nombre: l.nombre, alcances: [...l.alcances], dias: null });
  }

  poner<K extends keyof Borrador>(campo: K, valor: Borrador[K]): void {
    const b = this.borrador();
    if (b) this.borrador.set({ ...b, [campo]: valor });
  }

  marcar(alcance: string, si: boolean): void {
    const b = this.borrador();
    if (!b) return;
    const sin = b.alcances.filter((a) => a !== alcance);
    this.borrador.set({ ...b, alcances: si ? [...sin, alcance] : sin });
  }

  async guardar(): Promise<void> {
    const b = this.borrador();
    if (!b || !this.puedeGuardar()) return;
    this.guardando.set(true);
    try {
      if (b.id === null) {
        const r = await this.api.post<{ llave: LlaveDto; secreto: string }>('/integraciones/llaves', {
          nombre: b.nombre.trim(),
          alcances: b.alcances,
          dias: b.dias,
        });
        this.recien.set({ clave: r.llave.clave, secreto: r.secreto });
      } else {
        await this.api.put(`/integraciones/llaves/${b.id}/alcances`, { alcances: b.alcances });
        this.toast.add({ severity: 'success', summary: 'Llave actualizada', detail: b.nombre });
      }
      this.borrador.set(null);
      await this.cargar();
    } catch (e) {
      const m = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: m ?? 'Algo salió mal' });
    } finally {
      this.guardando.set(false);
    }
  }

  revocar(l: LlaveDto): void {
    this.confirmar.confirm({
      header: 'Revocar la llave',
      message: `«${l.nombre}» deja de funcionar en el acto y no se puede volver a prender. Lo que la use dejará de leer la app.`,
      acceptLabel: 'Revocar',
      rejectLabel: 'Cancelar',
      acceptButtonProps: { severity: 'danger' },
      rejectButtonProps: { severity: 'secondary', text: true },
      accept: () => void this.revocarYa(l),
    });
  }

  private async revocarYa(l: LlaveDto): Promise<void> {
    try {
      await this.api.post(`/integraciones/llaves/${l.id}/revocar`, {});
      this.toast.add({ severity: 'success', summary: 'Llave revocada', detail: l.nombre });
      await this.cargar();
    } catch (e) {
      const m = e instanceof HttpErrorResponse ? e.error?.message : null;
      this.toast.add({ severity: 'error', summary: 'No se pudo revocar', detail: m ?? 'Algo salió mal' });
    }
  }

  async copiar(texto: string, aviso: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(texto);
      this.toast.add({ severity: 'success', summary: aviso });
    } catch {
      this.toast.add({ severity: 'warn', summary: 'No se pudo copiar', detail: 'Selecciona el texto y cópialo a mano' });
    }
  }
}
