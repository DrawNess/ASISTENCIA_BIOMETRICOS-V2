import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type { TerminosAceptacionDto, TerminosDePersona, TerminosRespuesta } from '@asistencia/shared';
import { ApiService } from '../../core/api.service';

/** El video "Antes de empezar", si descargas/app.json lo nombra (`videoDatos` y `posterDatos`; docs/33). */
export interface VideoDatos {
  src: string;
  poster: string | null;
}

/** Términos de uso y aviso de privacidad (ADR-084): el texto vigente y la aceptación. */
@Injectable({ providedIn: 'root' })
export class TerminosService {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);
  private video?: Promise<VideoDatos | null>;

  estado(): Promise<TerminosRespuesta> {
    return this.api.get<TerminosRespuesta>('/terminos');
  }

  aceptar(version: string): Promise<TerminosAceptacionDto> {
    return this.api.post<TerminosAceptacionDto>('/terminos/aceptar', { version });
  }

  dePersona(empleadoId: number): Promise<TerminosDePersona> {
    return this.api.get<TerminosDePersona>(`/terminos/persona/${empleadoId}`);
  }

  /** Una sola lectura de app.json por sesión; null si no hay video todavía. */
  videoDatos(): Promise<VideoDatos | null> {
    this.video ??= firstValueFrom(this.http.get<{ videoDatos?: string; posterDatos?: string }>('/descargas/app.json'))
      .then((j) => (j.videoDatos ? { src: `/descargas/${j.videoDatos}`, poster: j.posterDatos ? `/descargas/${j.posterDatos}` : null } : null))
      .catch(() => null);
    return this.video;
  }
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** "2026-10-22" → "22 de octubre de 2026". */
export function fechaLarga(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split('-').map(Number);
  return m >= 1 && m <= 12 ? `${d} de ${MESES[m - 1]} de ${a}` : iso;
}

/** ISO con hora → "22 de octubre de 2026, 17:15" (hora local). */
export function fechaHora(iso: string): string {
  const f = new Date(iso);
  if (Number.isNaN(f.getTime())) return iso;
  const hh = String(f.getHours()).padStart(2, '0');
  const mm = String(f.getMinutes()).padStart(2, '0');
  return `${f.getDate()} de ${MESES[f.getMonth()]} de ${f.getFullYear()}, ${hh}:${mm}`;
}
