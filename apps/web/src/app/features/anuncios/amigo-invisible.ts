import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { ConfirmationService, MessageService } from 'primeng/api';
import { ConfirmDialogModule } from 'primeng/confirmdialog';
import { AVISO_AMIGO_INVISIBLE } from '@asistencia/shared';
import { ApiService } from '../../core/api.service';

interface Sucursal {
  id: number;
  nombre: string;
  personas: number;
}

interface Persona {
  /** Negativo: alguien que no está en la app (solo su nombre). */
  id: number;
  nombre: string;
  sucursalId: number;
  cargo: string | null;
  conCuenta: boolean;
  deFuera?: boolean;
}

interface PersonaPareja {
  id: number | null;
  nombre: string;
  sucursal: string;
  cargo: string | null;
  deFuera: boolean;
}

interface Sorteo {
  id: number;
  titulo: string;
  mensaje: string;
  creado: string;
  por: string | null;
  terminado: string | null;
  parejas: Array<{ da: PersonaPareja; recibe: PersonaPareja; conAnuncio: boolean; loVio: boolean }>;
}

const MENSAJE = 'Es un secreto: no le cuentes a nadie a quién te tocó.';

/** "SANDRA BURGOA" → "Sandra Burgoa": los nombres de la planilla, para el anuncio. */
function nombrePropio(t: string): string {
  return t
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/(^|\s)(\p{L})/gu, (_m, e: string, l: string) => e + l.toUpperCase());
}

/** Iguales o con una letra de más, de menos o cambiada ("patrica" y "patricia"). */
function casiIgual(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let dif = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++dif > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return dif + (a.length - i) + (b.length - j) <= 1;
}

/** Las columnas que no son nombres: el número de fila y los títulos de la planilla. */
const NO_ES_NOMBRE = /^(n|no|nro|\d+)$/;
const ENCABEZADO = /^(regala|le regala a|quien regala|a quien|a quien le regala|da|recibe|nombre)$/;

/**
 * Busca a una persona por el nombre pegado. Primero quien tiene todas esas palabras; si no hay,
 * quien en la app tiene un nombre corto contenido en el pegado («Mauricio.Ramos»); si tampoco,
 * con una letra de diferencia en alguna palabra. Dos registros con el mismo nombre (la misma
 * persona en dos biométricos): el que tiene cuenta.
 */
function buscarPersona(texto: string, gente: Persona[]): { p: Persona; dos: boolean } | 'varios' | null {
  const partes = normal(texto).split(' ').filter(Boolean);
  if (!partes.length) return null;
  const igual = (t: string, n: string) => n === t || (t.length >= 3 && n.startsWith(t));
  const nivel = (p: Persona): number => {
    const nombre = normal(p.nombre).split(' ').filter(Boolean);
    if (partes.every((t) => nombre.some((n) => igual(t, n)))) return 3;
    if (nombre.length > 0 && nombre.every((n) => partes.includes(n))) return 2;
    if (partes.length >= 3 && partes.every((t) => nombre.some((n) => igual(t, n) || (t.length >= 4 && casiIgual(t, n))))) return 1;
    return 0;
  };
  const niveles = gente.map(nivel);
  const mejor = Math.max(0, ...niveles);
  if (!mejor) return null;
  let hallados = gente.filter((_p, i) => niveles[i] === mejor);
  const dos = hallados.length > 1 && new Set(hallados.map((p) => normal(p.nombre))).size === 1;
  if (dos) {
    const conCuenta = hallados.filter((p) => p.conCuenta);
    if (conCuenta.length === 1) hallados = conCuenta;
  }
  return hallados.length === 1 ? { p: hallados[0]!, dos } : 'varios';
}

/** "José Álvarez" → "jose alvarez", para comparar nombres pegados de una planilla. */
function normal(t: string): string {
  return t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-zñ0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Amigo invisible (2026-12-16). RR.HH. ya sorteó: aquí elige las sucursales que entran, carga
 * a quién le regala cada persona (a mano o pegando la lista) y lo manda. A cada persona con
 * cuenta le llega un aviso sin el nombre y ve, fijado arriba en Anuncios, a quién le regala;
 * nadie más lo ve. Las parejas quedan aquí para RR.HH. y el admin.
 */
@Component({
  selector: 'app-amigo-invisible',
  imports: [FormsModule, DatePipe, RouterLink, ConfirmDialogModule],
  providers: [ConfirmationService],
  templateUrl: './amigo-invisible.html',
  styleUrls: ['../tolerancias/tolerancias.css', './amigo-invisible.css'],
})
export class AmigoInvisible implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  private readonly confirmar = inject(ConfirmationService);

  readonly sucursales = signal<Sucursal[]>([]);
  readonly personas = signal<Persona[]>([]);
  readonly sorteos = signal<Sorteo[] | null>(null);

  readonly sucursalIds = signal<number[]>([]);
  /** Quienes de esas sucursales no entran. */
  readonly fuera = signal<Set<number>>(new Set());
  /** Quien regala → a quien. */
  readonly regalaA = signal<Record<number, number | null>>({});
  readonly titulo = signal('Intercambio navideño');
  readonly mensaje = signal(MENSAJE);
  readonly pegado = signal('');
  readonly sinEncontrar = signal<string[]>([]);
  /** Lo que la lista pegada leyó distinto, para revisar antes de enviar. */
  readonly revisar = signal<string[]>([]);
  /** Gente que no está en la app: entra con su nombre y se le dice en persona. */
  readonly externos = signal<Persona[]>([]);
  readonly nuevoExterno = signal('');
  readonly enviando = signal(false);
  readonly abierto = signal<number | null>(null);

  /** La gente de las sucursales elegidas, en orden. */
  readonly lista = computed(() => {
    const ids = new Set(this.sucursalIds());
    return this.personas().filter((p) => ids.has(p.sucursalId));
  });
  readonly participantes = computed(() => [...this.lista().filter((p) => !this.fuera().has(p.id)), ...this.externos()]);
  /** Las filas de la tabla: la gente de las sucursales y, al final, la que no está en la app. */
  readonly filas = computed(() => [
    ...this.lista().map((p) => ({ p, dentro: !this.fuera().has(p.id) })),
    ...this.externos().map((p) => ({ p, dentro: true })),
  ]);
  readonly nombreSucursal = computed(() => new Map(this.sucursales().map((s) => [s.id, s.nombre])));

  /** Cuantas veces le toca a cada uno recibir: mas de una es un error. */
  private readonly vecesRecibe = computed(() => {
    const n = new Map<number, number>();
    const dentro = new Set(this.participantes().map((p) => p.id));
    for (const p of this.participantes()) {
      const r = this.regalaA()[p.id];
      if (r && dentro.has(r)) n.set(r, (n.get(r) ?? 0) + 1);
    }
    return n;
  });

  readonly error = computed((): string | null => {
    const gente = this.participantes();
    if (gente.length < 2) return 'Elige las sucursales y deja al menos 2 personas';
    const dentro = new Set(gente.map((p) => p.id));
    const sinPareja = gente.filter((p) => {
      const r = this.regalaA()[p.id];
      return !r || !dentro.has(r);
    });
    if (sinPareja.length) return `Falta a quién le regala: ${sinPareja.map((p) => p.nombre).join(', ')}`;
    const repetidos = gente.filter((p) => (this.vecesRecibe().get(p.id) ?? 0) > 1);
    if (repetidos.length) return `Reciben dos regalos: ${repetidos.map((p) => p.nombre).join(', ')}`;
    const nadie = gente.filter((p) => !this.vecesRecibe().has(p.id));
    if (nadie.length) return `Nadie le regala a: ${nadie.map((p) => p.nombre).join(', ')}`;
    if (!this.titulo().trim()) return 'Falta el título';
    return null;
  });

  readonly sinCuenta = computed(() => this.participantes().filter((p) => !p.conCuenta));

  /** El texto del aviso al celular: el mismo que manda la API. */
  readonly aviso = AVISO_AMIGO_INVISIBLE;

  /** Como lo ve la primera persona de la lista que tiene cuenta. */
  readonly previa = computed(() => {
    const gente = this.participantes();
    const p = gente.find((x) => x.conCuenta && this.regalaA()[x.id]) ?? gente.find((x) => this.regalaA()[x.id]);
    const r = p ? gente.find((x) => x.id === this.regalaA()[p.id]) : null;
    if (!p || !r) return null;
    const nombre = r.nombre.replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim();
    return { para: p.nombre, cuerpo: [`Te tocó regalarle a ${r.cargo ? `${nombre} (${r.cargo})` : nombre}.`, this.mensaje().trim(), 'Solo tú ves este anuncio.'].filter(Boolean) };
  });

  async ngOnInit(): Promise<void> {
    try {
      const [o] = await Promise.all([this.api.get<{ sucursales: Sucursal[]; personas: Persona[] }>('/amigo-invisible/participantes'), this.cargar()]);
      this.sucursales.set(o.sucursales);
      this.personas.set(o.personas);
    } catch (e) {
      this.avisoError('No se pudo cargar', e);
    }
  }

  private async cargar(): Promise<void> {
    this.sorteos.set(await this.api.get<Sorteo[]>('/amigo-invisible'));
  }

  alternarSucursal(id: number): void {
    this.sucursalIds.update((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  }

  alternarPersona(id: number): void {
    this.fuera.update((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  elegir(da: number, valor: string): void {
    this.regalaA.update((m) => ({ ...m, [da]: valor ? Number(valor) : null }));
  }

  agregarExterno(): void {
    const nombre = nombrePropio(this.nuevoExterno());
    if (!nombre) return;
    if (this.participantes().some((p) => normal(p.nombre) === normal(nombre))) {
      this.toast.add({ severity: 'warn', summary: `${nombre} ya está en la lista` });
      return;
    }
    const id = Math.min(0, ...this.externos().map((e) => e.id)) - 1;
    this.externos.update((l) => [...l, { id, nombre, sucursalId: 0, cargo: null, conCuenta: false, deFuera: true }]);
    this.nuevoExterno.set('');
  }

  quitarExterno(id: number): void {
    this.externos.update((l) => l.filter((e) => e.id !== id));
    this.regalaA.update((m) => {
      const n: Record<number, number | null> = {};
      for (const [k, v] of Object.entries(m)) if (Number(k) !== id) n[Number(k)] = v === id ? null : v;
      return n;
    });
  }

  /** Las opciones de a quien le regala: los que entran menos uno mismo. */
  opcionesPara(id: number): Persona[] {
    return this.participantes().filter((p) => p.id !== id);
  }

  recibeDos(id: number): boolean {
    const r = this.regalaA()[id];
    return !!r && (this.vecesRecibe().get(r) ?? 0) > 1;
  }

  /**
   * Llena las parejas con una lista pegada: una por linea, quien regala y a quien le regala,
   * separados por una tabulacion (copiado de Excel), una flecha, un guion o un punto y coma.
   * La lista manda: busca en todas las sucursales, marca las que entran y deja afuera a quien
   * no esta en ella. Quien no esta en la app entra con su nombre.
   */
  llenarConLista(): void {
    const gente = this.personas();
    const faltan: string[] = [];
    const revisar = new Set<string>();
    const cambios: Record<number, number> = {};
    const entran = new Set<number>();
    const externos = new Map<string, Persona>();
    const resolver = (texto: string): Persona | 'varios' => {
      const r = buscarPersona(texto, gente);
      if (r === 'varios') return 'varios';
      if (!r) {
        const k = normal(texto);
        let e = externos.get(k);
        if (!e) {
          e = { id: -(externos.size + 1), nombre: nombrePropio(texto), sucursalId: 0, cargo: null, conCuenta: false, deFuera: true };
          externos.set(k, e);
        }
        revisar.add(`«${texto}» no está en la app: entra con su nombre y se le dice en persona.`);
        return e;
      }
      if (r.dos) {
        revisar.add(`«${texto}» tiene dos registros con el mismo nombre: va ${r.p.conCuenta ? 'el que tiene cuenta' : 'uno, sin cuenta'} (${this.nombreSucursal().get(r.p.sucursalId) ?? ''}).`);
      } else if (normal(r.p.nombre) !== normal(texto)) {
        revisar.add(`«${texto}» se leyó como ${r.p.nombre}.`);
      }
      return r.p;
    };
    for (const linea of this.pegado().split(/\r?\n/)) {
      if (!linea.trim()) continue;
      const partes = linea
        .split(/\t|→|->|=>|;|\s-\s|\s–\s/)
        .map((x) => x.trim())
        .filter((x) => x && !NO_ES_NOMBRE.test(normal(x)));
      if (partes.some((x) => ENCABEZADO.test(normal(x)))) continue;
      const [a, b] = partes;
      if (!a || !b) {
        faltan.push(`${linea.trim()} (no se ven dos nombres)`);
        continue;
      }
      const da = resolver(a);
      const recibe = resolver(b);
      if (da === 'varios' || recibe === 'varios') {
        faltan.push(`${linea.trim()} (hay más de una persona con ese nombre: escribe el apellido)`);
        continue;
      }
      cambios[da.id] = recibe.id;
      entran.add(da.id).add(recibe.id);
    }
    const n = Object.keys(cambios).length;
    this.sinEncontrar.set(faltan);
    this.revisar.set([...revisar]);
    if (n) {
      const suc = new Set(gente.filter((p) => entran.has(p.id)).map((p) => p.sucursalId));
      this.sucursalIds.set(this.sucursales().filter((s) => suc.has(s.id)).map((s) => s.id));
      this.fuera.set(new Set(gente.filter((p) => suc.has(p.sucursalId) && !entran.has(p.id)).map((p) => p.id)));
      this.externos.set([...externos.values()].filter((e) => entran.has(e.id)));
      this.regalaA.set(cambios);
    }
    this.toast.add({ severity: n ? 'success' : 'warn', summary: n ? `${n} ${n === 1 ? 'pareja cargada' : 'parejas cargadas'}` : 'No se cargó ninguna pareja' });
  }

  enviar(): void {
    if (this.error()) return;
    const gente = this.participantes();
    const conCuenta = gente.length - this.sinCuenta().length;
    const sin = this.sinCuenta();
    this.confirmar.confirm({
      header: 'Enviar el amigo invisible',
      message:
        `A ${conCuenta} ${conCuenta === 1 ? 'persona le llega' : 'personas les llega'} un aviso que no dice el nombre, y ` +
        `cada una ve fijado arriba en Anuncios a quién le regala. Nadie más lo ve.` +
        (sin.length ? ` Sin cuenta o fuera de la app (díselo en persona): ${sin.map((p) => p.nombre).join(', ')}.` : ''),
      icon: 'pi pi-gift',
      acceptLabel: 'Enviar',
      rejectLabel: 'Volver',
      rejectButtonStyleClass: 'p-button-text p-button-secondary',
      accept: () => void this.mandar(),
    });
  }

  private async mandar(): Promise<void> {
    this.enviando.set(true);
    try {
      // Alguien de la app va con su id; quien no está en la app, con su nombre.
      const gente = new Map(this.participantes().map((p) => [p.id, p]));
      const ref = (id: number): number | string => (id > 0 ? id : gente.get(id)!.nombre);
      const parejas = this.participantes().map((p) => ({ da: ref(p.id), recibe: ref(this.regalaA()[p.id]!) }));
      await this.api.post('/amigo-invisible', { titulo: this.titulo().trim(), mensaje: this.mensaje().trim(), parejas });
      this.toast.add({ severity: 'success', summary: 'Amigo invisible enviado', detail: `${parejas.length} parejas` });
      this.sucursalIds.set([]);
      this.fuera.set(new Set());
      this.regalaA.set({});
      this.pegado.set('');
      this.sinEncontrar.set([]);
      this.revisar.set([]);
      this.externos.set([]);
      await this.cargar();
    } catch (e) {
      this.avisoError('No se pudo enviar', e);
    } finally {
      this.enviando.set(false);
    }
  }

  terminar(s: Sorteo): void {
    this.confirmar.confirm({
      header: 'Terminar el amigo invisible',
      message: `«${s.titulo}» sale del muro de las ${s.parejas.length} personas. Hazlo después del intercambio de regalos.`,
      icon: 'pi pi-check-circle',
      acceptLabel: 'Terminar',
      rejectLabel: 'Volver',
      rejectButtonStyleClass: 'p-button-text p-button-secondary',
      accept: async () => {
        try {
          await this.api.post(`/amigo-invisible/${s.id}/terminar`, {});
          this.toast.add({ severity: 'success', summary: 'Amigo invisible terminado' });
          await this.cargar();
        } catch (e) {
          this.avisoError('No se pudo terminar', e);
        }
      },
    });
  }

  vieron(s: Sorteo): string {
    const con = s.parejas.filter((p) => p.conAnuncio);
    return `${con.filter((p) => p.loVio).length} de ${con.length} ya lo vieron`;
  }

  private avisoError(titulo: string, e: unknown): void {
    const detalle = e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : undefined;
    this.toast.add({ severity: 'error', summary: titulo, detail: detalle });
  }
}
