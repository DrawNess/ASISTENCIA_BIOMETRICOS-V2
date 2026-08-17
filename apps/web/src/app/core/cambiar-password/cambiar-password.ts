import { Component, inject, model, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { PasswordModule } from 'primeng/password';
import { MessageModule } from 'primeng/message';
import { ApiService } from '../api.service';

/** Cambio de contrasena propio. Disponible para cualquier rol desde el shell. */
@Component({
  selector: 'app-cambiar-password',
  imports: [ReactiveFormsModule, DialogModule, ButtonModule, PasswordModule, MessageModule],
  template: `
    <p-dialog
      header="Cambiar mi contrasena"
      [visible]="visible()"
      (visibleChange)="visible.set($event)"
      [modal]="true"
      [style]="{ width: '24rem' }"
      [draggable]="false"
    >
      <form class="flex flex-col gap-4 pt-1" [formGroup]="form" (ngSubmit)="guardar()">
        <label class="flex flex-col gap-1.5">
          <span class="text-gx-muted text-xs font-semibold">Contrasena actual</span>
          <p-password
            formControlName="actual"
            [feedback]="false"
            [toggleMask]="true"
            styleClass="w-full"
            inputStyleClass="w-full"
          />
        </label>
        <label class="flex flex-col gap-1.5">
          <span class="text-gx-muted text-xs font-semibold">Nueva contrasena (min. 8)</span>
          <p-password
            formControlName="nueva"
            [toggleMask]="true"
            styleClass="w-full"
            inputStyleClass="w-full"
          />
        </label>
        @if (error(); as e) {
          <p-message severity="error" [text]="e" />
        }
      </form>
      <ng-template #footer>
        <p-button
          label="Cancelar"
          severity="secondary"
          [text]="true"
          (onClick)="visible.set(false)"
        />
        <p-button label="Cambiar" [loading]="guardando()" (onClick)="guardar()" />
      </ng-template>
    </p-dialog>
  `,
})
export class CambiarPassword {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);

  readonly visible = model(false);
  readonly guardando = signal(false);
  readonly error = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    actual: ['', Validators.required],
    nueva: ['', [Validators.required, Validators.minLength(8)]],
  });

  async guardar(): Promise<void> {
    if (this.form.invalid || this.guardando()) {
      this.form.markAllAsTouched();
      return;
    }
    this.guardando.set(true);
    this.error.set(null);
    try {
      await this.api.post('/auth/cambiar-password', this.form.getRawValue());
      this.toast.add({ severity: 'success', summary: 'Contrasena cambiada' });
      this.form.reset({ actual: '', nueva: '' });
      this.visible.set(false);
    } catch (e) {
      this.error.set(
        e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
          ? e.error.message
          : 'No se pudo cambiar',
      );
    } finally {
      this.guardando.set(false);
    }
  }
}
