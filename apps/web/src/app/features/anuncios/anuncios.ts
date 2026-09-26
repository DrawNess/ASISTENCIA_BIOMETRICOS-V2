import { Component, computed, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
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
import { AnuncioDialogo } from './anuncio-dialogo';
import { EncuadreFoto } from './encuadre-foto';
import { CENTRADO, estiloEncuadre, type Encuadre } from './formato-anuncio';

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const PALETA = ['#004ab1', '#29a8e0', '#21b0a0', '#f5c33b', '#f28c38', '#6abf69', '#8b7fd4', '#e05d5d'];
const POR_PAGINA = 24;
const MAX_FOTOS = 4;
const YOUTUBE = /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([\w-]{11})/;

type Filtro = 'todos' | 'noLeidos' | 'fijados' | 'eventos' | 'mios' | 'archivados';

interface ResumenDto {
  todos: number;
  noLeidos: number;
  fijados: number;
  eventos: number;
  mios: number;
  archivados: number;
}

interface DestinosDto {
  empresa: boolean;
  areas: Array<{ id: number; nombre: string }>;
}

interface FotoLista {
  mime: string;
  base64: string;
  vista: string; // dataURL para el preview
  /** Que parte se ve en las tarjetas (formato unico 16:9). */
  encuadre: Encuadre;
}

/**
 * Tablon de anuncios: grilla de tarjetas cuadradas (las mismas del Inicio)
 * con buscador, filtros con conteo y "Cargar mas"; el detalle se abre en un
 * dialogo con enlace propio (?id=). A la derecha, los proximos eventos y,
 * para quien publica, cuanto se leyo lo suyo.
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
    AnuncioCard,
    AnuncioDialogo,
    EncuadreFoto,
  ],
  templateUrl: './anuncios.html',
})
export class Anuncios implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly ruta = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly auth = inject(AuthService);

  readonly lista = signal<AnuncioDto[]>([]);
  readonly cargando = signal(true);
  readonly cargandoMas = signal(false);
  readonly hayMas = signal(false);
  readonly resumen = signal<ResumenDto | null>(null);
  readonly proximos = signal<AnuncioDto[]>([]);
  readonly misAnuncios = signal<AnuncioDto[]>([]);
  readonly destinos = signal<DestinosDto>({ empresa: false, areas: [] });
  /** Los que eran nuevos al cargarlos: mantienen el badge durante la visita. */
  readonly nuevos = signal<Set<number>>(new Set());

  readonly filtro = signal<Filtro>('todos');
  readonly busqueda = signal('');
  private esperaBusqueda: ReturnType<typeof setTimeout> | undefined;

  /** El detalle abierto sale de la URL (?id=): se puede compartir y el Atras lo cierra. */
  readonly abiertoId = toSignal(
    this.ruta.queryParamMap.pipe(
      map((q) => {
        const id = Number(q.get('id'));
        return Number.isInteger(id) && id > 0 ? id : null;
      }),
    ),
    { initialValue: null },
  );

  // ---------- editor ----------
  readonly modal = signal(false);
  readonly editando = signal<AnuncioDto | null>(null);
  readonly guardando = signal(false);
  readonly arrastrando = signal(false);
  titulo = '';
  cuerpo = '';
  destinoId: number | 0 = 0; // 0 = toda la empresa
  fijado = false;
  fotos: FotoLista[] = [];
  /** Al editar: las fotos que ya tiene y las que se van a sacar. */
  fotosExistentes: number[] = [];
  fotosQuitar = new Set<number>();
  /** Encuadre de las fotos que ya tiene el anuncio (por id). */
  encuadresExistentes: Record<number, Encuadre> = {};
  readonly estiloEncuadre = estiloEncuadre;

  /** Foto que se esta encuadrando (nueva por indice o existente por id) y el valor en edicion. */
  readonly encuadrando = signal<{ src: string; nueva: number | null; existente: number | null } | null>(null);
  readonly valorEncuadre = signal<Encuadre>(CENTRADO);
  esEvento = false;
  eventoFecha = '';
  eventoHora = '19:00';
  eventoLugar = '';

  readonly puedePublicar = computed(() => this.destinos().empresa || this.destinos().areas.length > 0);

  readonly filtros = computed(() => {
    const r = this.resumen();
    const lista: Array<{ value: Filtro; label: string; n: number | null; icono: string }> = [
      { value: 'todos', label: 'Todos', n: r?.todos ?? null, icono: 'pi-th-large' },
      { value: 'noLeidos', label: 'Sin leer', n: r?.noLeidos ?? null, icono: 'pi-circle-fill' },
      { value: 'fijados', label: 'Fijados', n: r?.fijados ?? null, icono: 'pi-thumbtack' },
      { value: 'eventos', label: 'Eventos', n: r?.eventos ?? null, icono: 'pi-calendar' },
    ];
    if (this.puedePublicar() || (r?.mios ?? 0) > 0) {
      lista.push({ value: 'mios', label: 'Mis publicaciones', n: r?.mios ?? null, icono: 'pi-user' });
    }
    if (this.puedePublicar() || (r?.archivados ?? 0) > 0) {
      lista.push({ value: 'archivados', label: 'Archivados', n: r?.archivados ?? null, icono: 'pi-inbox' });
    }
    return lista;
  });

  ngOnInit(): void {
    void this.cargar();
    void this.cargarResumen();
    void this.cargarLaterales();
    void this.api
      .get<DestinosDto>('/anuncios/destinos')
      .then((d) => {
        this.destinos.set(d);
        this.destinoId = d.empresa ? 0 : (d.areas[0]?.id ?? 0);
        const q = this.ruta.snapshot.queryParamMap;
        // atajos: /anuncios?nuevo=1 abre el editor; ?editar=5 abre ese anuncio para editar
        if (q.get('nuevo') && this.puedePublicar()) this.nuevo();
        const editar = Number(q.get('editar'));
        if (editar > 0) void this.editarPorId(editar);
      })
      .catch(() => undefined);
    this.destroyRef.onDestroy(() => {
      if (this.esperaBusqueda) clearTimeout(this.esperaBusqueda);
    });
  }

  // ---------- lista ----------

  private consulta(desde: number): string {
    const p = new URLSearchParams({ filtro: this.filtro(), limite: String(POR_PAGINA), desde: String(desde) });
    const q = this.busqueda().trim();
    if (q) p.set('q', q);
    return `/anuncios?${p.toString()}`;
  }

  private async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const lista = await this.api.get<AnuncioDto[]>(this.consulta(0));
      this.lista.set(lista);
      this.hayMas.set(lista.length === POR_PAGINA);
      this.nuevos.set(new Set(lista.filter((a) => !a.loVi).map((a) => a.id)));
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo cargar el tablon', detail: msg(e) });
    } finally {
      this.cargando.set(false);
    }
  }

  async cargarMas(): Promise<void> {
    this.cargandoMas.set(true);
    try {
      const mas = await this.api.get<AnuncioDto[]>(this.consulta(this.lista().length));
      const ya = new Set(this.lista().map((a) => a.id));
      this.lista.update((l) => [...l, ...mas.filter((a) => !ya.has(a.id))]);
      this.nuevos.update((s) => new Set([...s, ...mas.filter((a) => !a.loVi).map((a) => a.id)]));
      this.hayMas.set(mas.length === POR_PAGINA);
    } finally {
      this.cargandoMas.set(false);
    }
  }

  private async cargarResumen(): Promise<void> {
    this.resumen.set(await this.api.get<ResumenDto>('/anuncios/resumen').catch(() => null));
  }

  private async cargarLaterales(): Promise<void> {
    const [proximos, mios] = await Promise.all([
      this.api.get<AnuncioDto[]>('/anuncios?filtro=proximos&limite=5').catch(() => []),
      this.api.get<AnuncioDto[]>('/anuncios?filtro=mios&limite=5').catch(() => []),
    ]);
    this.proximos.set(proximos);
    this.misAnuncios.set(mios);
  }

  /** Despues de publicar, editar, fijar o archivar: todo al dia. */
  recargar(): void {
    void this.cargar();
    void this.cargarResumen();
    void this.cargarLaterales();
  }

  elegirFiltro(f: Filtro): void {
    if (this.filtro() === f) return;
    this.filtro.set(f);
    void this.cargar();
  }

  buscar(texto: string): void {
    this.busqueda.set(texto);
    if (this.esperaBusqueda) clearTimeout(this.esperaBusqueda);
    this.esperaBusqueda = setTimeout(() => void this.cargar(), 300);
  }

  limpiarBusqueda(): void {
    this.busqueda.set('');
    void this.cargar();
  }

  /** Una tarjeta se vio de verdad: baja el contador de "Sin leer". */
  alVer(id: number): void {
    this.resumen.update((r) => (r ? { ...r, noLeidos: Math.max(0, r.noLeidos - 1) } : r));
    this.lista.update((l) => l.map((a) => (a.id === id ? { ...a, loVi: true } : a)));
  }

  // ---------- detalle (por URL) ----------

  abrir(id: number): void {
    void this.router.navigate([], { relativeTo: this.ruta, queryParams: { id }, queryParamsHandling: 'merge' });
  }

  cerrarDetalle(): void {
    void this.router.navigate([], { relativeTo: this.ruta, queryParams: { id: null }, queryParamsHandling: 'merge' });
  }

  // ---------- lateral ----------

  diaDe(iso: string): string {
    return String(new Date(iso).getDate());
  }

  mesDe(iso: string): string {
    return MESES_CORTOS[new Date(iso).getMonth()] ?? '';
  }

  conHora(iso: string): boolean {
    const d = new Date(iso);
    return d.getHours() !== 0 || d.getMinutes() !== 0;
  }

  porcentaje(l: { vieron: number; audiencia: number } | null | undefined): number {
    return l && l.audiencia > 0 ? Math.round((l.vieron / l.audiencia) * 100) : 0;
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

  primerNombre(): string {
    return this.miNombre().split(/\s+/)[0] ?? '';
  }

  // ---------- editor ----------

  readonly opcionesDestino = computed(() => [
    ...(this.destinos().empresa ? [{ label: 'Toda la empresa', value: 0 }] : []),
    ...this.destinos().areas.map((a) => ({ label: `Area: ${a.nombre}`, value: a.id })),
  ]);

  /** Atajo del composer: publicar directamente como evento. */
  nuevoEvento(): void {
    this.nuevo();
    this.esEvento = true;
  }

  nuevo(): void {
    this.editando.set(null);
    this.titulo = '';
    this.cuerpo = '';
    this.destinoId = this.destinos().empresa ? 0 : (this.destinos().areas[0]?.id ?? 0);
    this.fijado = false;
    this.fotos = [];
    this.fotosExistentes = [];
    this.fotosQuitar = new Set();
    this.encuadresExistentes = {};
    this.esEvento = false;
    this.eventoFecha = '';
    this.eventoHora = '19:00';
    this.eventoLugar = '';
    this.modal.set(true);
  }

  editar(a: AnuncioDto): void {
    this.cerrarDetalle();
    this.editando.set(a);
    this.titulo = a.titulo;
    this.cuerpo = a.cuerpo;
    this.destinoId = a.area?.id ?? 0;
    this.fijado = a.fijado;
    this.fotos = [];
    this.fotosExistentes = [...a.fotos];
    this.fotosQuitar = new Set();
    this.encuadresExistentes = Object.fromEntries(a.fotos.map((id, i) => [id, a.encuadres?.[i] ?? CENTRADO]));
    this.esEvento = !!(a.eventoFecha || a.eventoLugar);
    if (a.eventoFecha) {
      const d = new Date(a.eventoFecha);
      const dos = (n: number) => String(n).padStart(2, '0');
      this.eventoFecha = `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
      this.eventoHora = d.getHours() || d.getMinutes() ? `${dos(d.getHours())}:${dos(d.getMinutes())}` : '';
    } else {
      this.eventoFecha = '';
      this.eventoHora = '19:00';
    }
    this.eventoLugar = a.eventoLugar ?? '';
    this.modal.set(true);
  }

  private async editarPorId(id: number): Promise<void> {
    try {
      const a = await this.api.get<AnuncioDto>(`/anuncios/${id}`);
      if (a.mio) this.editar(a);
    } catch {
      /* ya no existe o no me toca: queda el tablon */
    }
    void this.router.navigate([], { relativeTo: this.ruta, queryParams: { editar: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  /** Cuantas fotos va a tener: las que quedan mas las nuevas. */
  totalFotos(): number {
    return this.fotosExistentes.filter((f) => !this.fotosQuitar.has(f)).length + this.fotos.length;
  }

  alternarQuitar(fotoId: number): void {
    const s = new Set(this.fotosQuitar);
    if (s.has(fotoId)) {
      if (this.totalFotos() >= MAX_FOTOS) {
        this.toast.add({ severity: 'warn', summary: 'Hasta 4 fotos por anuncio' });
        return;
      }
      s.delete(fotoId);
    } else {
      s.add(fotoId);
    }
    this.fotosQuitar = s;
  }

  urlFoto(fotoId: number): string {
    return `/api/v1/anuncios/fotos/${fotoId}`;
  }

  tieneVideo(): boolean {
    return YOUTUBE.test(this.cuerpo);
  }

  /** Fotos elegidas, arrastradas o pegadas: se achican en el navegador (max 1600px). */
  async sumarFotos(archivos: File[]): Promise<void> {
    for (const archivo of archivos) {
      if (!archivo.type.startsWith('image/')) continue;
      if (this.totalFotos() >= MAX_FOTOS) {
        this.toast.add({ severity: 'warn', summary: 'Hasta 4 fotos por anuncio' });
        break;
      }
      try {
        const { vista, ancho, alto } = await comprimir(archivo);
        this.fotos = [...this.fotos, { mime: 'image/jpeg', base64: vista.split(',')[1] ?? '', vista, encuadre: CENTRADO }];
        // Una foto que no es apaisada (un flyer vertical) se recorta mucho: se abre el encuadre.
        const proporcion = ancho / Math.max(1, alto);
        if (archivos.length === 1 && (proporcion < 1.5 || proporcion > 2.1)) this.abrirEncuadreNueva(this.fotos.length - 1);
      } catch {
        this.toast.add({ severity: 'error', summary: 'No se pudo leer la foto', detail: archivo.name });
      }
    }
  }

  elegirFotos(evento: Event): void {
    const input = evento.target as HTMLInputElement;
    const archivos = Array.from(input.files ?? []);
    input.value = '';
    void this.sumarFotos(archivos);
  }

  alArrastrar(e: DragEvent): void {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    this.arrastrando.set(true);
  }

  alSoltar(e: DragEvent): void {
    e.preventDefault();
    this.arrastrando.set(false);
    void this.sumarFotos(Array.from(e.dataTransfer?.files ?? []));
  }

  /** Pegar una captura o una imagen copiada (Ctrl+V) la suma como foto. */
  alPegar(e: ClipboardEvent): void {
    const archivos = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
    if (archivos.length === 0) return;
    e.preventDefault();
    void this.sumarFotos(archivos);
  }

  abrirEncuadreNueva(i: number): void {
    const f = this.fotos[i];
    if (!f) return;
    this.valorEncuadre.set(f.encuadre);
    this.encuadrando.set({ src: f.vista, nueva: i, existente: null });
  }

  abrirEncuadreExistente(id: number): void {
    this.valorEncuadre.set(this.encuadresExistentes[id] ?? CENTRADO);
    this.encuadrando.set({ src: this.urlFoto(id), nueva: null, existente: id });
  }

  aplicarEncuadre(): void {
    const en = this.encuadrando();
    if (!en) return;
    const v = this.valorEncuadre();
    if (en.nueva !== null) this.fotos = this.fotos.map((f, i) => (i === en.nueva ? { ...f, encuadre: v } : f));
    if (en.existente !== null) this.encuadresExistentes = { ...this.encuadresExistentes, [en.existente]: v };
    this.encuadrando.set(null);
  }

  quitarFoto(indice: number): void {
    this.fotos = this.fotos.filter((_, i) => i !== indice);
  }

  async publicar(): Promise<void> {
    if (!this.titulo.trim() || !this.cuerpo.trim()) {
      this.toast.add({ severity: 'warn', summary: 'Ponele titulo y contenido' });
      return;
    }
    if (this.esEvento && !this.eventoFecha && !this.eventoLugar.trim()) {
      this.toast.add({ severity: 'warn', summary: 'Al evento le falta la fecha o el lugar' });
      return;
    }
    this.guardando.set(true);
    // hora local del navegador -> ISO UTC, como en la agenda (sin hora = todo el dia)
    const conEvento = this.esEvento && this.eventoFecha;
    const a = this.editando();
    const cuerpo = {
      titulo: this.titulo.trim(),
      cuerpo: this.cuerpo.trim(),
      areaId: this.destinoId === 0 ? null : this.destinoId,
      fijado: this.fijado,
      eventoFecha: conEvento
        ? new Date(`${this.eventoFecha}T${this.eventoHora || '00:00'}:00`).toISOString()
        : null,
      eventoLugar: this.esEvento ? this.eventoLugar.trim() || null : null,
      ...(this.fotos.length ? { fotos: this.fotos.map((f) => ({ mime: f.mime, base64: f.base64, encuadre: f.encuadre })) } : {}),
      ...(a && this.fotosQuitar.size ? { fotosQuitar: [...this.fotosQuitar] } : {}),
      ...(a
        ? {
            encuadres: this.fotosExistentes
              .filter((id) => !this.fotosQuitar.has(id))
              .map((id) => ({ id, ...(this.encuadresExistentes[id] ?? CENTRADO) })),
          }
        : {}),
    };
    try {
      let id: number;
      if (a) {
        await this.api.patch(`/anuncios/${a.id}`, cuerpo);
        id = a.id;
      } else {
        id = (await this.api.post<{ id: number }>('/anuncios', cuerpo)).id;
      }
      this.modal.set(false);
      this.toast.add({ severity: 'success', summary: a ? 'Anuncio actualizado' : 'Anuncio publicado' });
      if (!a && this.filtro() !== 'todos') this.filtro.set('todos');
      this.recargar();
      this.abrir(id);
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: msg(e) });
    } finally {
      this.guardando.set(false);
    }
  }
}

/** Achica la imagen a 1600px max y la devuelve como dataURL JPEG, con su tamanio. */
function comprimir(archivo: File): Promise<{ vista: string; ancho: number; alto: number }> {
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
      resolver({ vista: lienzo.toDataURL('image/jpeg', 0.82), ancho: lienzo.width, alto: lienzo.height });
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
