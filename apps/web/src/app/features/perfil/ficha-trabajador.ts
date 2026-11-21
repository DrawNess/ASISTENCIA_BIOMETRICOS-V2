import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Avatar } from '../../core/avatar';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { DialogModule } from 'primeng/dialog';
import { EncuadreFoto } from '../anuncios/encuadre-foto';
import { CENTRADO, type Encuadre } from '../anuncios/formato-anuncio';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { SueldoErpComponent } from './sueldo-erp';
import { RequisitosComponent } from '../kardex/requisitos';
import { FiniquitoComponent } from './finiquito';

export interface ContactoDto {
  orden?: number;
  nombre: string;
  parentesco?: string | null;
  telefono?: string | null;
  telefonoAlt?: string | null;
  direccion?: string | null;
  observacion?: string | null;
}

export interface FichaDto {
  nombres?: string | null;
  apellidoPaterno?: string | null;
  apellidoMaterno?: string | null;
  ci?: string | null;
  fechaNacimiento?: string | null;
  estadoCivil?: string | null;
  emailPersonal?: string | null;
  emailCorporativo?: string | null;
  telefono?: string | null;
  direccion?: string | null;
  direccionMaps?: string | null;
  cargo?: string | null;
  fechaIngreso?: string | null;
  tipoContrato?: string | null;
  genero?: 'femenino' | 'masculino' | 'otro' | null;
  salarioBasico?: number | string | null;
  banco?: string | null;
  numeroCuenta?: string | null;
  titularCuenta?: string | null;
  /** Foto de perfil corporativa (ruta con ?v=); la maneja su propio endpoint. */
  fotoUrl?: string | null;
  contactos?: ContactoDto[];
}

interface RespuestaFicha {
  id: number;
  pin: string;
  nombre: string;
  activo: boolean;
  sucursal: { codigo: string; nombre: string };
  area: { nombre: string; color: string | null } | null;
  ficha: FichaDto | null;
  puedeEditar: boolean;
  /** A quien reporta segun el organigrama (cadena de cargos o jefe del area). */
  jefeDirecto: { nombres: string; via: string } | null;
  /** Quien aprueba sus permisos: el primero de la cadena que tiene usuario. */
  aprueba?: { nombres: string; via: string } | null;
  /** Con la integracion con el ERP prendida: a quien corresponde y que campos vinieron de alla (ADR-047). */
  erp?: {
    empleado: string;
    nombre: string | null;
    camposBloqueados: string[];
    datosTraidos: string | null;
    /** Datos que con el ERP conectado no se guardan en la app: se ven y se cambian en el ERP (ADR-055). */
    camposSoloErp: string[];
    /** Del canal de personas (2026-11-21): su unidad del ERP y su puesto del organigrama. */
    unidad?: string | null;
    puesto?: string | null;
  } | null;
}

const ESTADOS_CIVILES = ['Soltero', 'Casado', 'Divorciado', 'Viudo', 'Union libre'];
const CONTRATOS = ['Indefinido', 'Plazo fijo', 'Por obra', 'Consultoria', 'Pasantia'];
const GENEROS = [
  { label: 'Femenino', value: 'femenino' },
  { label: 'Masculino', value: 'masculino' },
  { label: 'Otro', value: 'otro' },
];

/**
 * Ficha del trabajador. La misma vista sirve para "Mi perfil" (el trabajador
 * edita sus datos) y para RRHH (que ademas edita lo laboral y el corporativo).
 */
@Component({
  selector: 'app-ficha-trabajador',
  imports: [SueldoErpComponent, RequisitosComponent, FiniquitoComponent, FormsModule, ButtonModule, InputTextModule, SelectModule, DialogModule, EncuadreFoto, NgTemplateOutlet, RouterLink, Avatar],
  templateUrl: './ficha-trabajador.html',
})
export class FichaTrabajador implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);

  /** null = la ficha del usuario logueado (/mi-ficha). */
  readonly empleadoId = input<number | null>(null);
  /** En la página de una persona (pestaña Ficha) la cabecera la pone la página: aquí solo las secciones. */
  readonly sinCabecera = input(false);
  /** Avisa cuando guardó: la página de la persona vuelve a leer su cabecera. */
  readonly guardada = output<void>();

  readonly datos = signal<RespuestaFicha | null>(null);
  readonly cargando = signal(true);
  readonly error = signal('');
  readonly guardando = signal(false);
  readonly f = signal<FichaDto>({});
  readonly contactos = signal<ContactoDto[]>([]);

  readonly estadosCiviles = ESTADOS_CIVILES;
  readonly contratos = CONTRATOS;
  readonly generos = GENEROS;
  /** Catalogo de cargos de la empresa (Configuracion → Cargos); RRHH elige de aca. */
  readonly cargos = signal<Array<{ nombre: string; areaNombre: string | null }>>([]);

  /** El catalogo agrupado por area, como el organigrama. */
  readonly gruposCargos = computed(() => {
    const grupos: Array<{ label: string; items: Array<{ label: string; value: string }> }> = [];
    for (const c of this.cargos()) {
      const label = c.areaNombre ?? 'Sin area';
      let g = grupos.find((x) => x.label === label);
      if (!g) {
        g = { label, items: [] };
        grupos.push(g);
      }
      g.items.push({ label: c.nombre, value: c.nombre });
    }
    return grupos;
  });

  /** RRHH y admin tocan tambien cargo, ingreso, contrato y correo corporativo. */
  readonly esStaff = computed(() => this.auth.tiene('fichas.gestionar'));
  private readonly bloqueados = computed(() => new Set(this.datos()?.erp?.camposBloqueados ?? []));

  /** El campo vino del ERP: se ve con candado y no se edita aca. */
  delErp(campo: string): boolean {
    return this.bloqueados().has(campo);
  }

  private readonly soloErp = computed(() => new Set(this.datos()?.erp?.camposSoloErp ?? []));

  /** Con el ERP conectado, el dato esta solo alla: la app no lo guarda ni lo muestra (ADR-055). */
  enErp(campo: string): boolean {
    return this.soloErp().has(campo);
  }

  /** El sueldo lo ve la persona (el suyo) y el admin; nadie mas (ADR-055). */
  /** El sueldo y el finiquito son del admin (ADR-082): la persona no ve el suyo. */
  readonly verSueldo = computed(() => this.auth.tiene('sueldos.ver'));
  readonly editaSueldo = computed(() => this.auth.tiene('sueldos.ver'));
  readonly puedeEditar = computed(() => this.datos()?.puedeEditar ?? false);
  /** Mi equipo en los atajos: quien tiene gente a cargo o ve a toda la empresa (ADR-079). */
  readonly veEquipo = computed(() => this.auth.tiene('reportes.ver') || this.auth.tiene('agenda.equipo') || this.auth.tiene('permisos.aprobar'));

  // ---------- leer y editar de a una seccion (ADR-079) ----------

  readonly editando = signal<Seccion | null>(null);
  /** Los contactos con nombre, para leerlos (editando se ve uno vacio para completar). */
  readonly contactosCargados = computed(() => this.contactos().filter((c) => c.nombre?.trim()));

  empezarEdicion(seccion: Seccion): void {
    if (this.editando() !== null) return;
    this.editando.set(seccion);
  }

  /** Vuelve a lo guardado y cierra la seccion. */
  cancelarEdicion(): void {
    const r = this.datos();
    if (r) this.tomarDe(r);
    this.editando.set(null);
  }

  async guardarSeccion(): Promise<void> {
    if (await this.guardar()) this.editando.set(null);
  }

  private tomarDe(r: RespuestaFicha): void {
    this.f.set({ ...(r.ficha ?? {}) });
    const contactos = (r.ficha?.contactos ?? []).map((c) => ({ ...c }));
    this.contactos.set(contactos.length ? contactos : [{ nombre: '', parentesco: '', telefono: '' }]);
  }

  // ---------- formato para leer ----------

  /** "JHAMMIL NESTOR CALLE CANAVIRI" → "Jhammil Nestor Calle Canaviri". */
  readonly nombreBonito = computed(() =>
    (this.datos()?.nombre ?? '')
      .split(/\s+/)
      .map((p) => (p === p.toUpperCase() ? p.charAt(0) + p.slice(1).toLocaleLowerCase('es') : p))
      .join(' '),
  );

  texto(v: string | number | null | undefined): string {
    return v === null || v === undefined || String(v).trim() === '' ? '—' : String(v);
  }

  /** "18 de diciembre de 2024". */
  fechaLarga(iso: string): string {
    const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
    return isNaN(d.getTime()) ? iso : d.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
  }

  /** "1 año y 10 meses", "8 meses", "12 días". */
  antiguedad(iso: string): string {
    const desde = new Date(`${iso.slice(0, 10)}T12:00:00`);
    const hoy = new Date();
    let meses = (hoy.getFullYear() - desde.getFullYear()) * 12 + (hoy.getMonth() - desde.getMonth());
    if (hoy.getDate() < desde.getDate()) meses--;
    if (meses <= 0) {
      const dias = Math.max(0, Math.floor((hoy.getTime() - desde.getTime()) / 86_400_000));
      return `${dias} ${dias === 1 ? 'día' : 'días'}`;
    }
    const anios = Math.floor(meses / 12);
    const resto = meses % 12;
    const partes = [];
    if (anios > 0) partes.push(`${anios} ${anios === 1 ? 'año' : 'años'}`);
    if (resto > 0) partes.push(`${resto} ${resto === 1 ? 'mes' : 'meses'}`);
    return partes.join(' y ');
  }

  /** "27 años". */
  edad(iso: string): string {
    const n = new Date(`${iso.slice(0, 10)}T12:00:00`);
    const hoy = new Date();
    let anios = hoy.getFullYear() - n.getFullYear();
    if (hoy.getMonth() < n.getMonth() || (hoy.getMonth() === n.getMonth() && hoy.getDate() < n.getDate())) anios--;
    return `${anios} años`;
  }

  /** "75685855 · 2345678" o "Sin teléfono". */
  telefonosDe(c: ContactoDto): string {
    return [c.telefono, c.telefonoAlt].filter((t) => !!t?.trim()).join(' · ') || 'Sin teléfono';
  }

  generoTexto(v: string | null | undefined): string {
    return GENEROS.find((g) => g.value === v)?.label ?? '—';
  }

  /** "Bs 3.500,00". */
  salarioTexto(v: number | string | null | undefined): string {
    if (v === null || v === undefined || v === '') return '—';
    const n = Number(v);
    return isNaN(n) ? String(v) : `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  readonly ruta = computed(() => {
    const id = this.empleadoId();
    return id ? `/empleados/${id}/ficha` : '/mi-ficha';
  });

  readonly iniciales = computed(() => {
    const n = this.datos()?.nombre ?? '';
    return (
      n
        .split(/[\s.]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() ?? '')
        .join('') || '?'
    );
  });

  async ngOnInit(): Promise<void> {
    if (this.esStaff()) {
      this.api
        .get<Array<{ nombre: string; areaNombre: string | null }>>('/cargos')
        .then((c) => this.cargos.set(c))
        .catch(() => this.cargos.set([]));
    }
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const r = await this.api.get<RespuestaFicha & { vinculado?: boolean }>(this.ruta());
      if (r.vinculado === false) {
        this.error.set(
          'Tu cuenta no está vinculada a un empleado, así que todavía no tienes ficha.',
        );
        return;
      }
      this.datos.set(r);
      this.tomarDe(r);
    } catch (e) {
      // 404 en /mi-ficha = el usuario no esta vinculado a ningun empleado
      this.error.set(msg(e));
    } finally {
      this.cargando.set(false);
    }
  }

  set<K extends keyof FichaDto>(campo: K, valor: FichaDto[K]): void {
    this.f.update((v) => ({ ...v, [campo]: valor }));
  }

  setContacto(i: number, campo: keyof ContactoDto, valor: string): void {
    this.contactos.update((cs) => cs.map((c, j) => (j === i ? { ...c, [campo]: valor } : c)));
  }

  agregarContacto(): void {
    this.contactos.update((cs) => [...cs, { nombre: '', parentesco: '', telefono: '' }]);
  }

  quitarContacto(i: number): void {
    this.contactos.update((cs) => cs.filter((_, j) => j !== i));
  }

  /** Fechas: el input date da 'YYYY-MM-DD'; la API devuelve ISO completo. */
  soloFecha(v?: string | null): string {
    return v ? v.slice(0, 10) : '';
  }

  // ---------- foto de perfil corporativa ----------

  readonly subiendoFoto = signal(false);

  /** Si es mi propia ficha, la barra de arriba muestra la foto nueva sin recargar. */
  private alCambiarMiFoto(fotoUrl: string | null): void {
    const id = this.empleadoId();
    if (id !== null && id !== this.auth.usuario()?.empleadoId) return;
    this.auth.usuario.update((u) => (u ? { ...u, fotoUrl } : u));
  }

  private rutaFoto(): string {
    const id = this.empleadoId();
    return id ? `/empleados/${id}/foto` : '/mi-ficha/foto';
  }

  /** La foto elegida, esperando el encuadre (2026-10-19): se centra y acerca a mano antes de subirla. */
  readonly encuadrando = signal<{ imagen: HTMLImageElement; src: string } | null>(null);
  valorEncuadre: Encuadre = CENTRADO;

  /** Elegir foto: se abre el encuadre (el círculo, como se ve en la barra y el muro). */
  async elegirFoto(evento: Event): Promise<void> {
    const input = evento.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    if (!archivo) return;
    if (!archivo.type.startsWith('image/')) {
      this.toast.add({ severity: 'warn', summary: 'Elige una imagen (JPG, PNG o WebP)' });
      return;
    }
    try {
      const imagen = await cargarImagen(archivo);
      this.valorEncuadre = CENTRADO;
      this.encuadrando.set({ imagen, src: imagen.src });
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo leer la imagen', detail: msg(e) });
    }
  }

  /** "Listo" en el encuadre: se recorta lo que se ve, en cuadrado de 512 px, y se sube. */
  async aplicarEncuadre(): Promise<void> {
    const en = this.encuadrando();
    if (!en || this.subiendoFoto()) return;
    this.subiendoFoto.set(true);
    try {
      const dataUrl = recortarConEncuadre(en.imagen, this.valorEncuadre, 512);
      const r = await this.api.put<{ fotoUrl: string }>(this.rutaFoto(), {
        mime: 'image/jpeg',
        base64: dataUrl.split(',')[1] ?? '',
      });
      this.f.update((f) => ({ ...f, fotoUrl: r.fotoUrl }));
      this.alCambiarMiFoto(r.fotoUrl);
      this.cancelarEncuadre();
      this.toast.add({ severity: 'success', summary: 'Foto actualizada', detail: 'Ya se ve en la barra, el Inicio y el tablón.' });
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo subir la foto', detail: msg(e) });
    } finally {
      this.subiendoFoto.set(false);
    }
  }

  cancelarEncuadre(): void {
    const en = this.encuadrando();
    if (en) URL.revokeObjectURL(en.src);
    this.encuadrando.set(null);
  }

  async quitarFoto(): Promise<void> {
    try {
      await this.api.del(this.rutaFoto());
      this.f.update((f) => ({ ...f, fotoUrl: null }));
      this.alCambiarMiFoto(null);
      this.toast.add({ severity: 'success', summary: 'Foto quitada' });
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo quitar', detail: msg(e) });
    }
  }

  /** Guarda toda la ficha (la API recibe todo); true si salió bien. */
  async guardar(): Promise<boolean> {
    this.guardando.set(true);
    try {
      const r = await this.api.put<{ areaAsignada?: { id: number; nombre: string } | null }>(this.ruta(), {
        ...this.f(),
        fechaNacimiento: this.soloFecha(this.f().fechaNacimiento) || null,
        fechaIngreso: this.soloFecha(this.f().fechaIngreso) || null,
        contactos: this.contactos().filter((c) => c.nombre?.trim()),
      });
      this.toast.add({
        severity: 'success',
        summary: 'Ficha guardada',
        detail: r.areaAsignada ? `Por su cargo, pasa al area ${r.areaAsignada.nombre}` : undefined,
        life: r.areaAsignada ? 6000 : 3000,
      });
      await this.cargar();
      this.guardada.emit();
      return true;
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: msg(e) });
      return false;
    } finally {
      this.guardando.set(false);
    }
  }
}

/** Las secciones de la ficha que se editan de a una. */
type Seccion = 'personales' | 'contacto' | 'laboral' | 'bancario' | 'emergencia';

function msg(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string'
    ? e.error.message
    : 'Algo salió mal';
}

/** Carga el archivo como imagen (sin subirla todavía), para encuadrarla. */
export function cargarImagen(archivo: File): Promise<HTMLImageElement> {
  return new Promise((resolver, rechazar) => {
    const url = URL.createObjectURL(archivo);
    const imagen = new Image();
    imagen.onload = () => resolver(imagen);
    imagen.onerror = () => {
      URL.revokeObjectURL(url);
      rechazar(new Error('No se pudo leer la imagen'));
    };
    imagen.src = url;
  });
}

/**
 * Recorta de la imagen exactamente lo que se ve en el encuadre cuadrado
 * (object-fit: cover + object-position x% y% + scale(zoom) con origen en el
 * mismo punto) y lo deja en un cuadrado de `lado` px, JPEG.
 */
export function recortarConEncuadre(imagen: HTMLImageElement, e: Encuadre, lado: number): string {
  const W = imagen.naturalWidth;
  const H = imagen.naturalHeight;
  // El marco mide 1 × 1: todo es proporcional, da igual su tamaño en pantalla
  const s0 = Math.max(1 / W, 1 / H); // cover
  const ox = (1 - W * s0) * (e.x / 100); // object-position
  const oy = (1 - H * s0) * (e.y / 100);
  const px = e.x / 100; // el origen del zoom
  const py = e.y / 100;
  // La esquina (0,0) del marco antes del zoom: P + (q − P) / zoom
  const q0x = px - px / e.zoom;
  const q0y = py - py / e.zoom;
  const tam = 1 / e.zoom; // lo que ocupa el marco antes del zoom
  const sx = (q0x - ox) / s0;
  const sy = (q0y - oy) / s0;
  const sw = tam / s0;
  const destino = Math.min(lado, Math.max(64, Math.round(sw)));
  const lienzo = document.createElement('canvas');
  lienzo.width = destino;
  lienzo.height = destino;
  const ctx = lienzo.getContext('2d');
  if (!ctx) throw new Error('Tu navegador no pudo procesar la imagen');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, destino, destino);
  ctx.drawImage(imagen, sx, sy, sw, sw, 0, 0, destino, destino);
  return lienzo.toDataURL('image/jpeg', 0.86);
}
