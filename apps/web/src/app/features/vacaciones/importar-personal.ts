import { Component, inject, model, output, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { ApiService } from '../../core/api.service';
import {
  CAMPO_IMPORTADO,
  fechaCorta,
  type FilaImportadaDto,
  type ImportacionDto,
} from './vacaciones-modelo';

/**
 * Importar datos de personal desde la plantilla Excel: descargar, llenar,
 * subir. El sistema muestra primero que va a cambiar y aplica solo al
 * confirmar. Una celda vacia nunca borra lo que ya esta cargado.
 */
@Component({
  selector: 'app-importar-personal',
  imports: [ButtonModule, DialogModule],
  templateUrl: './importar-personal.html',
})
export class ImportarPersonal {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);

  readonly visible = model(false);
  /** Se emite cuando se aplicaron cambios, para recargar la tabla de atras. */
  readonly importado = output<void>();

  readonly descargando = signal(false);
  readonly leyendo = signal(false);
  readonly aplicando = signal(false);
  readonly archivo = signal<{ nombre: string; base64: string } | null>(null);
  readonly previa = signal<ImportacionDto | null>(null);

  readonly campoLabel = CAMPO_IMPORTADO;

  async descargarPlantilla(): Promise<void> {
    if (this.descargando()) return;
    this.descargando.set(true);
    try {
      const res = await fetch('/api/v1/vacaciones/plantilla', { credentials: 'include' });
      if (!res.ok) throw new Error('descarga');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'plantilla_personal.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      this.toast.add({ severity: 'error', summary: 'No se pudo descargar la plantilla' });
    } finally {
      this.descargando.set(false);
    }
  }

  /** Lee el archivo elegido y pide la vista previa. */
  async elegirArchivo(evento: Event): Promise<void> {
    const input = evento.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.leyendo.set(true);
    this.previa.set(null);
    try {
      const base64 = await leerBase64(file);
      this.archivo.set({ nombre: file.name, base64 });
      this.previa.set(
        await this.api.post<ImportacionDto>('/vacaciones/importar', { base64, confirmar: false }),
      );
    } catch (e) {
      this.archivo.set(null);
      this.toast.add({ severity: 'error', summary: 'No se pudo leer', detail: mensajeDe(e) });
    } finally {
      this.leyendo.set(false);
    }
  }

  async confirmar(): Promise<void> {
    const a = this.archivo();
    if (!a || this.aplicando()) return;
    this.aplicando.set(true);
    try {
      const r = await this.api.post<ImportacionDto>('/vacaciones/importar', {
        base64: a.base64,
        confirmar: true,
      });
      this.toast.add({
        severity: 'success',
        summary: 'Datos importados',
        detail: `${r.resumen.conCambios} personas actualizadas`,
      });
      this.cerrar();
      this.importado.emit();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo importar', detail: mensajeDe(e) });
    } finally {
      this.aplicando.set(false);
    }
  }

  cerrar(): void {
    this.visible.set(false);
    this.archivo.set(null);
    this.previa.set(null);
  }

  cambiosDe(f: FilaImportadaDto): { campo: string; antes: string; despues: string }[] {
    return Object.entries(f.cambios).map(([campo, c]) => ({
      campo: this.campoLabel[campo] ?? campo,
      antes: this.valor(campo, c.antes),
      despues: this.valor(campo, c.despues),
    }));
  }

  cantidadCambios(f: FilaImportadaDto): number {
    return Object.keys(f.cambios).length;
  }

  private valor(campo: string, v: unknown): string {
    if (v === null || v === undefined || v === '') return '—';
    if (campo === 'fechaIngreso') return fechaCorta(String(v));
    if (campo === 'genero') return v === 'femenino' ? 'F' : v === 'masculino' ? 'M' : 'O';
    if (campo === 'salarioBasico') return `Bs ${Number(v).toLocaleString('es-BO')}`;
    return String(v);
  }
}

function leerBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(new Error('lectura'));
    r.readAsDataURL(file);
  });
}

function mensajeDe(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Revisa el archivo e intenta de nuevo';
}
