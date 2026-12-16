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
  id: number;
  nombre: string;
  sucursalId: number;
  cargo: string | null;
  conCuenta: boolean;
}

interface PersonaPareja {
  id: number;
  nombre: string;
  sucursal: string;
  cargo: string | null;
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
  readonly enviando = signal(false);
  readonly abierto = signal<number | null>(null);

  /** La gente de las sucursales elegidas, en orden. */
  readonly lista = computed(() => {
    const ids = new Set(this.sucursalIds());
    return this.personas().filter((p) => ids.has(p.sucursalId));
  });
  readonly participantes = computed(() => this.lista().filter((p) => !this.fuera().has(p.id)));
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

  /** Como lo ve la primera persona de la lista. */
  readonly previa = computed(() => {
    const p = this.participantes().find((x) => this.regalaA()[x.id]);
    const r = p ? this.personas().find((x) => x.id === this.regalaA()[p.id]) : null;
    if (!p || !r) return null;
    return { para: p.nombre, cuerpo: [`Te tocó regalarle a ${r.cargo ? `${r.nombre} (${r.cargo})` : r.nombre}.`, this.mensaje().trim(), 'Solo tú ves este anuncio.'].filter(Boolean) };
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
   */
  llenarConLista(): void {
    const gente = this.lista();
    const buscar = (texto: string): Persona | null | 'varios' => {
      const partes = normal(texto).split(' ').filter(Boolean);
      if (!partes.length) return null;
      const hallados = gente.filter((p) => {
        const nombre = normal(p.nombre).split(' ');
        return partes.every((t) => nombre.some((n) => n === t || (t.length >= 3 && n.startsWith(t))));
      });
      return hallados.length === 1 ? hallados[0]! : hallados.length > 1 ? 'varios' : null;
    };
    const faltan: string[] = [];
    const cambios: Record<number, number> = {};
    const entran = new Set<number>();
    for (const linea of this.pegado().split(/\r?\n/)) {
      if (!linea.trim()) continue;
      const [a, b] = linea
        .split(/\t|→|->|=>|;|\s-\s|\s–\s/)
        .map((x) => x.trim())
        .filter(Boolean);
      if (!a || !b) {
        faltan.push(`${linea.trim()} (no se ven dos nombres)`);
        continue;
      }
      const da = buscar(a);
      const recibe = buscar(b);
      if (da === 'varios' || recibe === 'varios') {
        faltan.push(`${linea.trim()} (hay más de una persona con ese nombre: escribe el apellido)`);
        continue;
      }
      if (!da || !recibe) {
        faltan.push(`${linea.trim()} (no está en las sucursales elegidas)`);
        continue;
      }
      cambios[da.id] = recibe.id;
      entran.add(da.id).add(recibe.id);
    }
    this.regalaA.update((m) => ({ ...m, ...cambios }));
    this.fuera.update((s) => new Set([...s].filter((id) => !entran.has(id))));
    this.sinEncontrar.set(faltan);
    const n = Object.keys(cambios).length;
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
        (sin.length ? ` Sin cuenta en la app (díselo en persona): ${sin.map((p) => p.nombre).join(', ')}.` : ''),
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
      const parejas = this.participantes().map((p) => ({ da: p.id, recibe: this.regalaA()[p.id]! }));
      await this.api.post('/amigo-invisible', { titulo: this.titulo().trim(), mensaje: this.mensaje().trim(), parejas });
      this.toast.add({ severity: 'success', summary: 'Amigo invisible enviado', detail: `${parejas.length} parejas` });
      this.sucursalIds.set([]);
      this.fuera.set(new Set());
      this.regalaA.set({});
      this.pegado.set('');
      this.sinEncontrar.set([]);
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
