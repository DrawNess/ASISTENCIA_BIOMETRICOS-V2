import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Lo que dice descargas/app.json (lo escribe quien publica la versión; ver docs/32). */
interface InfoApp {
  version: string;
  archivo: string;
  tamanoMb?: number;
  fecha?: string;
  android?: string;
  novedades?: string[];
}

/**
 * /app: página pública para instalar la app del celular (ADR-083).
 * Descarga el APK desde /descargas/ y explica, paso a paso, las pantallas de
 * seguridad de Android. Sirve impresa como afiche (botón Imprimir).
 */
@Component({
  selector: 'app-instalar-app',
  imports: [RouterLink],
  templateUrl: './instalar-app.html',
  styleUrl: './instalar-app.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InstalarApp {
  private readonly http = inject(HttpClient);

  protected readonly info = signal<InfoApp | null>(null);
  protected readonly sinInfo = signal(false);
  /** El enlace público de esta página, el mismo que codifica public/qr-app.svg (ADR-083). */
  protected readonly enlace = 'https://asistencia.gemmatex.store/app';

  constructor() {
    this.http.get<InfoApp>('/descargas/app.json').subscribe({
      next: (i) => this.info.set(i),
      error: () => this.sinInfo.set(true),
    });
  }

  protected archivo(): string {
    return `/descargas/${this.info()?.archivo || 'gemmatex-asistencia.apk'}`;
  }

  protected fechaBonita(iso?: string): string {
    if (!iso) return '';
    const [a, m, d] = iso.split('-').map(Number);
    const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
    return `${d} de ${meses[m - 1]} de ${a}`;
  }

  protected imprimir(): void {
    window.print();
  }
}
