import { Component, computed, inject, input, model, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { PasswordModule } from 'primeng/password';
import { MessageModule } from 'primeng/message';
import { ApiService } from '../api.service';
import { AuthService } from '../auth.service';

/**
 * Cambio de contraseña propio, desde el menú de la cuenta (2026-10-19): la
 * actual, la nueva con su medidor y repetida, y las tres reglas que se van
 * marcando mientras escribe. Enter envía. Al cambiarla, la API cierra las
 * otras sesiones (la app del celular incluida). Con `obligatorio` (ADR-093:
 * entró con la clave inicial del admin) no se puede cerrar hasta cambiarla.
 */
@Component({
  selector: 'app-cambiar-password',
  imports: [ReactiveFormsModule, DialogModule, ButtonModule, PasswordModule, MessageModule],
  template: `
    <p-dialog
      [header]="obligatorio() ? 'Elige tu contraseña' : 'Cambiar mi contraseña'"
      [visible]="visible()"
      (visibleChange)="visible.set($event)"
      [modal]="true"
      [closable]="!obligatorio()"
      [closeOnEscape]="!obligatorio()"
      [dismissableMask]="false"
      [style]="{ width: '27rem', maxWidth: '94vw' }"
      [draggable]="false"
      (onShow)="alAbrir()"
    >
      <form class="flex flex-col gap-4 pt-1" [formGroup]="form" (ngSubmit)="guardar()">
        <p class="text-gx-muted -mt-1 text-sm">
          @if (obligatorio()) {
            Entraste con la clave inicial que te dio Sistemas. Antes de seguir, elige una contraseña tuya de al menos 8 caracteres: solo tú la sabes y sirve para la web y la app.
          } @else {
            Elige una contraseña nueva de al menos 8 caracteres. Al cambiarla se cierran tus otras sesiones, la app del celular incluida.
          }
        </p>

        <label class="flex flex-col gap-1.5">
          <span class="text-gx-muted text-xs font-semibold">{{ obligatorio() ? 'Clave inicial (la que te mandaron)' : 'Contraseña actual' }}</span>
          <p-password
            #actual
            formControlName="actual"
            [feedback]="false"
            [toggleMask]="true"
            autocomplete="current-password"
            styleClass="w-full"
            inputStyleClass="w-full"
          />
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-gx-muted text-xs font-semibold">Contraseña nueva</span>
          <p-password
            formControlName="nueva"
            [toggleMask]="true"
            autocomplete="new-password"
            promptLabel="Escribe la nueva"
            weakLabel="Débil"
            mediumLabel="Aceptable"
            strongLabel="Fuerte"
            styleClass="w-full"
            inputStyleClass="w-full"
          />
        </label>

        <label class="flex flex-col gap-1.5">
          <span class="text-gx-muted text-xs font-semibold">Repite la nueva</span>
          <p-password
            formControlName="repetida"
            [feedback]="false"
            [toggleMask]="true"
            autocomplete="new-password"
            styleClass="w-full"
            inputStyleClass="w-full"
          />
        </label>

        <!-- Las reglas, que se marcan solas -->
        <ul class="m-0 flex list-none flex-col gap-1 p-0 text-xs">
          @for (r of reglas(); track r.texto) {
            <li class="flex items-center gap-2" [class.text-gx-success]="r.ok" [class.text-gx-muted]="!r.ok">
              <i class="pi text-[0.7rem]" [class.pi-check-circle]="r.ok" [class.pi-circle]="!r.ok"></i>
              {{ r.texto }}
            </li>
          }
        </ul>

        @if (error(); as e) {
          <p-message severity="error" [text]="e" />
        }
        <!-- Enter envia el formulario -->
        <button type="submit" class="hidden" aria-hidden="true" tabindex="-1"></button>
      </form>
      <ng-template #footer>
        @if (!obligatorio()) {
          <p-button label="Cancelar" severity="secondary" [text]="true" (onClick)="visible.set(false)" />
        }
        <p-button [label]="obligatorio() ? 'Guardar mi contraseña' : 'Cambiar la contraseña'" icon="pi pi-check" [disabled]="!lista()" [loading]="guardando()" (onClick)="guardar()" />
      </ng-template>
    </p-dialog>
  `,
})
export class CambiarPassword {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);

  readonly visible = model(false);
  /** Primer ingreso con la clave inicial (ADR-093): sin Cancelar ni X hasta cambiarla. */
  readonly obligatorio = input(false);
  readonly guardando = signal(false);
  readonly error = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    actual: ['', Validators.required],
    nueva: ['', [Validators.required, Validators.minLength(8)]],
    repetida: ['', Validators.required],
  });

  private readonly valores = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  /** Las tres reglas que se van cumpliendo mientras escribe. */
  readonly reglas = computed(() => {
    const v = this.valores();
    const nueva = v.nueva ?? '';
    return [
      { texto: 'Al menos 8 caracteres', ok: nueva.length >= 8 },
      { texto: 'Distinta de la actual', ok: nueva.length > 0 && nueva !== (v.actual ?? '') },
      { texto: 'Las dos nuevas coinciden', ok: nueva.length > 0 && nueva === (v.repetida ?? '') },
    ];
  });
  readonly lista = computed(() => (this.valores().actual ?? '').length > 0 && this.reglas().every((r) => r.ok));

  alAbrir(): void {
    this.form.reset({ actual: '', nueva: '', repetida: '' });
    this.error.set(null);
  }

  async guardar(): Promise<void> {
    if (!this.lista() || this.guardando()) {
      this.form.markAllAsTouched();
      return;
    }
    this.guardando.set(true);
    this.error.set(null);
    try {
      const { actual, nueva } = this.form.getRawValue();
      await this.api.post('/auth/cambiar-password', { actual, nueva });
      this.toast.add({ severity: 'success', summary: 'Contraseña cambiada', detail: 'Las otras sesiones se cerraron.' });
      this.form.reset({ actual: '', nueva: '', repetida: '' });
      // Ya eligió la suya: el shell deja de exigirla y, si faltan, siguen los términos.
      this.auth.usuario.update((u) => (u ? { ...u, debeCambiarClave: false } : u));
      this.visible.set(false);
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : 'No se pudo cambiar la contraseña');
    } finally {
      this.guardando.set(false);
    }
  }
}
