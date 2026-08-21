import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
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
import { AnuncioCard, type AnuncioDto } from './anuncio-card';

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const PALETA = ['#004ab1', '#29a8e0', '#21b0a0', '#f5c33b', '#f28c38', '#6abf69', '#8b7fd4', '#e05d5d'];

interface DestinosDto {
  empresa: boolean;
  areas: Array<{ id: number; nombre: string }>;
}

interface FotoLista {
  mime: string;
  base64: string;
  vista: string; // dataURL para el preview
}

/**
 * Tablon de anuncios como feed (estilo red social): tarjetas con fotos,
 * me gusta y comentarios. Publican rrhh/admin y jefes (a sus areas).
 */
@Component({
  selector: 'app-anuncios',
  imports: [
    FormsModule,
    ButtonModule,
    DialogModule,
    InputTextModule,
    TextareaModule,
    SelectModule,
    CheckboxModule,
    AnuncioCard,
  ],
  templateUrl: './anuncios.html',
})
export class Anuncios implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly ruta = inject(ActivatedRoute);
  protected readonly auth = inject(AuthService);

  readonly lista = signal<AnuncioDto[]>([]);
  readonly cargando = signal(true);
  readonly destinos = signal<DestinosDto>({ empresa: false, areas: [] });
  readonly modal = signal(false);
  readonly editando = signal<AnuncioDto | null>(null);
  readonly guardando = signal(false);
  /** Los que eran nuevos al entrar: mantienen el badge durante la visita. */
  readonly nuevos = signal<Set<number>>(new Set());

  titulo = '';
  cuerpo = '';
  destinoId: number | 0 = 0; // 0 = toda la empresa
  fijado = false;
  fotos: FotoLista[] = [];
  esEvento = false;
  eventoFecha = '';
  eventoHora = '19:00';
  eventoLugar = '';

  readonly puedePublicar = computed(
    () => this.destinos().empresa || this.destinos().areas.length > 0,
  );

  // ---------- filtros y sidebar (estilo Bizneo) ----------

  readonly filtro = signal<'todos' | 'fijados' | 'eventos'>('todos');
  readonly filtros: Array<{ value: 'todos' | 'fijados' | 'eventos'; label: string }> = [
    { value: 'todos', label: 'Todos' },
    { value: 'fijados', label: 'Fijados' },
    { value: 'eventos', label: 'Eventos' },
  ];

  readonly listaFiltrada = computed(() => {
    const f = this.filtro();
    if (f === 'fijados') return this.lista().filter((a) => a.fijado);
    if (f === 'eventos') return this.lista().filter((a) => a.eventoFecha || a.eventoLugar);
    return this.lista();
  });

  /** Anuncios de evento que todavia no pasaron, para la columna lateral. */
  readonly eventosProximos = computed(() => {
    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    return this.lista()
      .filter((a) => a.eventoFecha && new Date(a.eventoFecha) >= hoy)
      .sort((x, y) => (x.eventoFecha! < y.eventoFecha! ? -1 : 1))
      .slice(0, 5);
  });

  readonly fijados = computed(() => this.lista().filter((a) => a.fijado).slice(0, 5));

  diaDe(iso: string): string {
    return String(new Date(iso).getDate());
  }

  mesDe(iso: string): string {
    return MESES_CORTOS[new Date(iso).getMonth()] ?? '';
  }

  horaDe(iso: string): string {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  miNombre(): string {
    const u = this.auth.usuario();
    return u?.nombreCompleto || u?.email || '';
  }

  misIniciales(): string {
    return (
      this.miNombre()
        .split(/[\s@.]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() ?? '')
        .join('') || '?'
    );
  }

  miColor(): string {
    let h = 0;
    for (const c of this.miNombre()) h = (h * 31 + c.charCodeAt(0)) | 0;
    return PALETA[Math.abs(h) % PALETA.length]!;
  }

  /** Atajo del composer: publicar directamente como evento. */
  nuevoEvento(): void {
    this.nuevo();
    this.esEvento = true;
  }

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
        // atajo del Inicio: /anuncios?nuevo=1 abre el editor directo
        if (this.ruta.snapshot.queryParamMap.get('nuevo') && this.puedePublicar()) this.nuevo();
      })
      .catch(() => undefined);
  }

  private async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const lista = await this.api.get<AnuncioDto[]>('/anuncios');
      this.lista.set(lista);
      this.nuevos.set(new Set(lista.filter((a) => !a.loVi).map((a) => a.id)));
      // entrar al tablon cuenta como visto
      const sinVer = lista.filter((a) => !a.loVi).map((a) => a.id);
      if (sinVer.length) {
        await this.api.post('/anuncios/vistos', { ids: sinVer }).catch(() => undefined);
      }
    } finally {
      this.cargando.set(false);
    }
  }

  recargar(): void {
    void this.cargar();
  }

  nuevo(): void {
    this.editando.set(null);
    this.titulo = '';
    this.cuerpo = '';
    this.destinoId = this.destinos().empresa ? 0 : (this.destinos().areas[0]?.id ?? 0);
    this.fijado = false;
    this.fotos = [];
    this.esEvento = false;
    this.eventoFecha = '';
    this.eventoHora = '19:00';
    this.eventoLugar = '';
    this.modal.set(true);
  }

  editar(a: AnuncioDto): void {
    this.editando.set(a);
    this.titulo = a.titulo;
    this.cuerpo = a.cuerpo;
    this.destinoId = a.area?.id ?? 0;
    this.fijado = a.fijado;
    this.fotos = []; // las fotos existentes no se editan (v1)
    this.esEvento = !!(a.eventoFecha || a.eventoLugar);
    if (a.eventoFecha) {
      const d = new Date(a.eventoFecha);
      const dos = (n: number) => String(n).padStart(2, '0');
      this.eventoFecha = `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
      this.eventoHora = `${dos(d.getHours())}:${dos(d.getMinutes())}`;
    } else {
      this.eventoFecha = '';
      this.eventoHora = '19:00';
    }
    this.eventoLugar = a.eventoLugar ?? '';
    this.modal.set(true);
  }

  /** Fotos elegidas: se achican en el navegador antes de subir (max 1600px). */
  async elegirFotos(evento: Event): Promise<void> {
    const input = evento.target as HTMLInputElement;
    const archivos = Array.from(input.files ?? []);
    input.value = '';
    for (const archivo of archivos) {
      if (this.fotos.length >= 4) {
        this.toast.add({ severity: 'warn', summary: 'Hasta 4 fotos por anuncio' });
        break;
      }
      if (!archivo.type.startsWith('image/')) continue;
      try {
        const vista = await comprimir(archivo);
        this.fotos = [...this.fotos, { mime: 'image/jpeg', base64: vista.split(',')[1] ?? '', vista }];
      } catch {
        this.toast.add({
          severity: 'error',
          summary: 'No se pudo leer la foto',
          detail: archivo.name,
        });
      }
    }
  }

  quitarFoto(indice: number): void {
    this.fotos = this.fotos.filter((_, i) => i !== indice);
  }

  async publicar(): Promise<void> {
    if (!this.titulo.trim() || !this.cuerpo.trim()) {
      this.toast.add({ severity: 'warn', summary: 'Ponele titulo y contenido' });
      return;
    }
    this.guardando.set(true);
    // hora local del navegador -> ISO UTC, como en la agenda
    const conEvento = this.esEvento && this.eventoFecha;
    const cuerpo = {
      titulo: this.titulo.trim(),
      cuerpo: this.cuerpo.trim(),
      areaId: this.destinoId === 0 ? null : this.destinoId,
      fijado: this.fijado,
      eventoFecha: conEvento
        ? new Date(`${this.eventoFecha}T${this.eventoHora || '00:00'}:00`).toISOString()
        : null,
      eventoLugar: this.esEvento ? this.eventoLugar.trim() || null : null,
      ...(this.fotos.length && !this.editando()
        ? { fotos: this.fotos.map((f) => ({ mime: f.mime, base64: f.base64 })) }
        : {}),
    };
    try {
      const a = this.editando();
      if (a) await this.api.patch(`/anuncios/${a.id}`, cuerpo);
      else await this.api.post('/anuncios', cuerpo);
      this.modal.set(false);
      this.toast.add({
        severity: 'success',
        summary: a ? 'Anuncio actualizado' : 'Anuncio publicado',
      });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: msg(e) });
    } finally {
      this.guardando.set(false);
    }
  }
}

/** Achica la imagen a 1600px max y la devuelve como dataURL JPEG. */
function comprimir(archivo: File): Promise<string> {
  return new Promise((resolver, rechazar) => {
    const url = URL.createObjectURL(archivo);
    const imagen = new Image();
    imagen.onload = () => {
      URL.revokeObjectURL(url);
      const MAX = 1600;
      const escala = Math.min(1, MAX / Math.max(imagen.width, imagen.height));
      const lienzo = document.createElement('canvas');
      lienzo.width = Math.round(imagen.width * escala);
      lienzo.height = Math.round(imagen.height * escala);
      const ctx = lienzo.getContext('2d');
      if (!ctx) {
        rechazar(new Error('sin canvas'));
        return;
      }
      ctx.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
      resolver(lienzo.toDataURL('image/jpeg', 0.82));
    };
    imagen.onerror = () => {
      URL.revokeObjectURL(url);
      rechazar(new Error('imagen invalida'));
    };
    imagen.src = url;
  });
}

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salio mal';
}
