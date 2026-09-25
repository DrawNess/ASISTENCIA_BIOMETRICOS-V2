import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/api.service';
import { BrandingService } from '../../core/branding.service';
import { SubirImagen } from './subir-imagen';

interface EmpresaDto {
  id: number;
  nombre: string;
  slug: string;
  timezone: string;
  branding: Record<string, unknown>;
}

/** Zonas de la region; se escribia a mano y cualquier error rompia el calculo. */
const ZONAS = [
  'America/La_Paz',
  'America/Lima',
  'America/Bogota',
  'America/Santiago',
  'America/Argentina/Buenos_Aires',
  'America/Asuncion',
  'America/Montevideo',
  'America/Guayaquil',
  'America/Caracas',
  'America/Mexico_City',
  'America/Sao_Paulo',
];

@Component({
  selector: 'app-empresa-config',
  imports: [ReactiveFormsModule, ButtonModule, InputTextModule, SelectModule, SubirImagen, CheckboxModule, FormsModule],
  templateUrl: './empresa-config.html',
})
export class EmpresaConfig implements OnInit {
  readonly zonas = ZONAS;

  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly fb = inject(FormBuilder);
  private readonly marca = inject(BrandingService);

  readonly empresa = signal<EmpresaDto | null>(null);
  /** Modulo de citas de la agenda (ajuste 'agenda'). */
  readonly citas = signal(true);
  readonly guardando = signal(false);
  /** Imagenes de marca; null = quitarla al guardar. */
  readonly logo = signal<string | null>(null);
  readonly isotipo = signal<string | null>(null);

  readonly form = this.fb.nonNullable.group({
    nombre: ['', Validators.required],
    timezone: ['America/La_Paz', Validators.required],
  });

  async ngOnInit(): Promise<void> {
    this.api.get<{ citas: boolean }>('/agenda/config').then((c) => this.citas.set(c.citas)).catch(() => undefined);
    const e = await this.api.get<EmpresaDto>('/empresa');
    this.empresa.set(e);
    this.form.patchValue({ nombre: e.nombre, timezone: e.timezone });
    const marca = e.branding ?? {};
    this.logo.set(typeof marca['logo'] === 'string' ? marca['logo'] : null);
    this.isotipo.set(typeof marca['isotipo'] === 'string' ? marca['isotipo'] : null);
  }

  async guardar(): Promise<void> {
    if (this.form.invalid) return;
    this.guardando.set(true);
    try {
      await this.api.patch('/empresa', {
        ...this.form.getRawValue(),
        // '' borra la imagen guardada; el backend mezcla con lo que ya habia
        branding: { logo: this.logo() ?? '', isotipo: this.isotipo() ?? '' },
      });
      await this.api.put('/config/agenda', { citas: this.citas() });
      // Refresca el logo del shell sin recargar la pagina
      this.marca.aplicar({
        nombre: this.form.getRawValue().nombre,
        logo: this.logo(),
        isotipo: this.isotipo(),
      });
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
