import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { InputTextModule } from 'primeng/inputtext';
import { TextareaModule } from 'primeng/textarea';
import { SelectModule } from 'primeng/select';
import { CheckboxModule } from 'primeng/checkbox';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';

export interface AnuncioDto {
  id: number;
  titulo: string;
  cuerpo: string;
  fijado: boolean;
  creado: string;
  autor: { id: number; nombreCompleto: string | null; email: string };
  area: { id: number; nombre: string; color: string | null } | null;
  vistosTotal: number;
  loVi: boolean;
  mio: boolean;
}

interface DestinosDto {
  empresa: boolean;
  areas: Array<{ id: number; nombre: string }>;
}

const YOUTUBE = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{11})/;

/**
 * Tablon de anuncios: comunicados fijables, para toda la empresa o por area.
 * Publican rrhh/admin y jefes (a sus areas); todos leen y queda el visto.
 */
@Component({
  selector: 'app-anuncios',
  imports: [
    DatePipe,
    FormsModule,
    ButtonModule,
    DialogModule,
    InputTextModule,
    TextareaModule,
    SelectModule,
    CheckboxModule,
  ],
  templateUrl: './anuncios.html',
})
export class Anuncios implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly sanitizador = inject(DomSanitizer);

  readonly lista = signal<AnuncioDto[]>([]);
  readonly cargando = signal(true);
  readonly destinos = signal<DestinosDto>({ empresa: false, areas: [] });
  readonly modal = signal(false);
  readonly editando = signal<AnuncioDto | null>(null);
  readonly guardando = signal(false);
  /** Los que eran nuevos al entrar: mantienen el badge durante la visita. */
  readonly nuevos = signal<Set<number>>(new Set());
  /** Videos de YouTube ya sanitizados (cachear evita recargar el iframe). */
  private videos = new Map<number, SafeResourceUrl>();

  titulo = '';
  cuerpo = '';
  destinoId: number | 0 = 0; // 0 = toda la empresa
  fijado = false;

  readonly puedePublicar = computed(
    () => this.destinos().empresa || this.destinos().areas.length > 0,
  );

  readonly opcionesDestino = computed(() => [
    ...(this.destinos().empresa ? [{ label: 'Toda la empresa', value: 0 }] : []),
    ...this.destinos().areas.map((a) => ({ label: `Area: ${a.nombre}`, value: a.id })),
  ]);

  ngOnInit(): void {
    void this.cargar();
    void this.api
      .get<DestinosDto>('/anuncios/destinos')
      .then((d) => {
        this.destinos.set(d);
        this.destinoId = d.empresa ? 0 : (d.areas[0]?.id ?? 0);
      })
      .catch(() => undefined);
  }

  private async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const lista = await this.api.get<AnuncioDto[]>('/anuncios');
      this.videos = new Map(
        lista
          .map((a) => [a.id, YOUTUBE.exec(a.cuerpo)?.[1]] as const)
          .filter((par): par is readonly [number, string] => !!par[1])
          .map(([id, video]) => [
            id,
            this.sanitizador.bypassSecurityTrustResourceUrl(
              `https://www.youtube.com/embed/${video}`,
            ),
          ]),
      );
      this.lista.set(lista);
      this.nuevos.set(new Set(lista.filter((a) => !a.loVi).map((a) => a.id)));
      // entrar al tablon cuenta como visto
      const sinVer = lista.filter((a) => !a.loVi).map((a) => a.id);
      if (sinVer.length) await this.api.post('/anuncios/vistos', { ids: sinVer }).catch(() => undefined);
    } finally {
      this.cargando.set(false);
    }
  }

  video(a: AnuncioDto): SafeResourceUrl | null {
    return this.videos.get(a.id) ?? null;
  }

  nombreAutor(a: AnuncioDto): string {
    return a.autor.nombreCompleto || a.autor.email;
  }

  esNuevo(a: AnuncioDto): boolean {
    return this.nuevos().has(a.id);
  }

  nuevo(): void {
    this.editando.set(null);
    this.titulo = '';
    this.cuerpo = '';
    this.destinoId = this.destinos().empresa ? 0 : (this.destinos().areas[0]?.id ?? 0);
    this.fijado = false;
    this.modal.set(true);
  }

  editar(a: AnuncioDto): void {
    this.editando.set(a);
    this.titulo = a.titulo;
    this.cuerpo = a.cuerpo;
    this.destinoId = a.area?.id ?? 0;
    this.fijado = a.fijado;
    this.modal.set(true);
  }

  async publicar(): Promise<void> {
    if (!this.titulo.trim() || !this.cuerpo.trim()) {
      this.toast.add({ severity: 'warn', summary: 'Ponele titulo y contenido' });
      return;
    }
    this.guardando.set(true);
    const cuerpo = {
      titulo: this.titulo.trim(),
      cuerpo: this.cuerpo.trim(),
      areaId: this.destinoId === 0 ? null : this.destinoId,
      fijado: this.fijado,
    };
    try {
      const a = this.editando();
      if (a) await this.api.patch(`/anuncios/${a.id}`, cuerpo);
      else await this.api.post('/anuncios', cuerpo);
      this.modal.set(false);
      this.toast.add({ severity: 'success', summary: a ? 'Anuncio actualizado' : 'Anuncio publicado' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: msg(e) });
    } finally {
      this.guardando.set(false);
    }
  }

  async fijar(a: AnuncioDto): Promise<void> {
    try {
      await this.api.patch(`/anuncios/${a.id}`, { fijado: !a.fijado });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo cambiar', detail: msg(e) });
    }
  }

  async archivar(a: AnuncioDto): Promise<void> {
    if (!confirm(`Archivar el anuncio "${a.titulo}"? Deja de verse en el tablon.`)) return;
    try {
      await this.api.patch(`/anuncios/${a.id}`, { archivado: true });
      this.toast.add({ severity: 'success', summary: 'Anuncio archivado' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo archivar', detail: msg(e) });
    }
  }
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
