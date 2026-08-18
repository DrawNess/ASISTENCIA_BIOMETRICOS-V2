import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { ApiService } from '../../core/api.service';

interface EmpresaDto {
  id: number;
  nombre: string;
  slug: string;
  timezone: string;
  branding: Record<string, unknown>;
}

@Component({
  selector: 'app-empresa-config',
  imports: [ReactiveFormsModule, ButtonModule, InputTextModule],
  templateUrl: './empresa-config.html',
})
export class EmpresaConfig implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);

  readonly empresa = signal<EmpresaDto | null>(null);
  readonly guardando = signal(false);

  readonly form = this.fb.nonNullable.group({
    nombre: ['', Validators.required],
    timezone: ['America/La_Paz', Validators.required],
  });

  async ngOnInit(): Promise<void> {
    const e = await this.api.get<EmpresaDto>('/empresa');
    this.empresa.set(e);
    this.form.patchValue({ nombre: e.nombre, timezone: e.timezone });
  }

  async guardar(): Promise<void> {
    if (this.form.invalid) return;
    this.guardando.set(true);
    try {
      await this.api.patch('/empresa', this.form.getRawValue());
      this.toast.add({ severity: 'success', summary: 'Empresa actualizada' });
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg(e) });
    } finally {
      this.guardando.set(false);
    }
  }
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
