import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, ElementRef, inject, signal, viewChild } from '@angular/core';

/** Lo que dice descargas/app.json (lo escribe quien publica la versión; ver docs/32). */
interface InfoApp {
  version: string;
  archivo: string;
  tamanoMb?: number;
  fecha?: string;
  android?: string;
  novedades?: string[];
  /** Video de cómo instalar (mp4 en descargas/) y su imagen de portada; si falta, la sección no se muestra. */
  video?: string;
  poster?: string;
}

/**
 * /app: instalar la app del celular (ADR-083), dentro del shell (con sesión).
 * Descarga el APK desde /descargas/ y explica, paso a paso, las pantallas de
 * seguridad de Android. Sirve impresa como afiche (botón Imprimir).
 */
@Component({
  selector: 'app-instalar-app',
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
  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');
  /** Dónde empieza cada paso en el video (tutorial.html en APP-ASISTENCIA/instalar-video). */
  protected readonly capitulos = [
    { nombre: 'Descarga', seg: 4, tiempo: '0:04' },
    { nombre: 'Permitir de esta fuente', seg: 21, tiempo: '0:21' },
    { nombre: 'Instalar y Play Protect', seg: 33.6, tiempo: '0:34' },
    { nombre: 'Entrar con tu cuenta', seg: 52, tiempo: '0:52' },
    { nombre: 'Actualizar', seg: 79, tiempo: '1:19' },
  ];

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

  protected poster(): string | null {
    const p = this.info()?.poster;
    return p ? `/descargas/${p}` : null;
  }

  /** Salta a un paso del video y lo reproduce. */
  protected ir(seg: number): void {
    const v = this.video()?.nativeElement;
    if (!v) return;
    v.currentTime = seg;
    void v.play();
  }

  protected imprimir(): void {
    window.print();
  }
}
