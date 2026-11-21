import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { ApiService, type EmpleadoReporteDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { FichaTrabajador, cargarImagen, recortarConEncuadre } from './ficha-trabajador';
import { CelularPersona } from '../marcas-fuera/celular-persona';
import { FichaAsistencia } from '../reportes/ficha-asistencia';
import { EncuadreFoto } from '../anuncios/encuadre-foto';
import { TerminosCard } from '../terminos/terminos-card';
import { saldoActivo, type MisVacacionesDto } from '../vacaciones/vacaciones-modelo';

/** Lo que `GET /mi-ficha` trae y la tarjeta "De un vistazo" usa. */
interface MiFichaDto {
  vinculado?: boolean;
  activo: boolean;
  ficha: { cargo?: string | null; telefono?: string | null; emailCorporativo?: string | null; emailPersonal?: string | null; fechaIngreso?: string | null; fotoUrl?: string | null } | null;
  jefeDirecto: { nombres: string; via: string } | null;
  /** Con el ERP: la foto que vino de allá no se cambia aquí (canal de personas, 2026-11-21). */
  erp?: { camposBloqueados: string[] } | null;
}

/**
 * Mi perfil (ADR-079; desde el 2026-10-21 con la propuesta A elegida por el usuario, ADR-081): la
 * misma pantalla limpia que ve RR.HH. de cada persona, pero de uno mismo y con lo que la API deja
 * ver (ADR-076). A la izquierda quién soy, "De un vistazo" y los accesos; a la derecha los
 * apartados Datos (la ficha de siempre, compacta, con "Editar"), Asistencia y Vacaciones. Sin
 * `asistencia.historial` solo se ve el mes en curso. Una cuenta sin empleado ve solo la ficha.
 */
@Component({
  selector: 'app-mi-perfil',
  imports: [RouterLink, ButtonModule, DialogModule, FichaTrabajador, CelularPersona, FichaAsistencia, EncuadreFoto, TerminosCard],
  template: `
    @if (!empleadoId) {
      <div class="perfil-v2">
        <div class="pf-titulo">
          <h1>Mi perfil</h1>
          <p>Tus datos personales, de contacto y laborales.</p>
        </div>
        <app-ficha-trabajador />
      </div>
    } @else if (emp(); as e) {
      <div class="fa-pagina">
      <app-ficha-asistencia
        modo="propio"
        [conDatos]="true"
        [emp]="e"
        [desde]="desde()"
        [hasta]="hasta()"
        [desdeMinimo]="desdeMinimo"
        [cargo]="cargo()"
        [reportaA]="reportaA()"
        [verVacaciones]="verVacaciones"
        notaDatos="Lo que puedes cambiar lleva &quot;Editar&quot;. El cargo, la fecha de ingreso y el tipo de contrato los administra RR.HH."
        (rango)="cambiarRango($event)"
      >
        @if (!fotoDelErp()) {
        <label bajoFoto class="fa-lnk fa-cambiar-foto">
          <i class="pi" [class.pi-camera]="!subiendoFoto()" [class.pi-spinner]="subiendoFoto()" [class.pi-spin]="subiendoFoto()"></i>
          {{ e.fotoUrl ? 'Cambiar foto' : 'Subir foto' }}
          <input type="file" accept="image/jpeg,image/png,image/webp" class="hidden" aria-label="Subir foto" (change)="elegirFoto($event)" [disabled]="subiendoFoto()" />
        </label>
        }

        <section ladoDatos class="fa-card">
          <h3>De un vistazo</h3>
          <ul class="fa-lista">
            <li><i class="pi pi-circle-fill fa-ico" [class.fa-ico-verde]="activo()" [class.fa-ico-gris]="!activo()" style="font-size: 9px"></i><span>Estado</span><b>{{ activo() ? 'Activo' : 'Inactivo' }}</b></li>
            @if (ingreso(); as fi) {
              <li><i class="pi pi-calendar fa-ico"></i><span>Ingreso</span><b>{{ fechaCorta(fi) }}</b></li>
              <li><i class="pi pi-history fa-ico"></i><span>Antigüedad</span><b>{{ antiguedad(fi) }}</b></li>
            }
            @if (telefono(); as t) {
              <li><i class="pi pi-phone fa-ico"></i><span>Teléfono</span><b>{{ t }}</b></li>
            }
            @if (correo(); as c) {
              <li><i class="pi pi-envelope fa-ico"></i><span>Correo</span><b class="fa-mail">{{ c }}</b></li>
            }
            @if (saldoVacacion() !== null) {
              <li><i class="pi pi-sun fa-ico"></i><span>Saldo de vacaciones</span><b>{{ saldoVacacion() }} días</b></li>
            }
          </ul>
        </section>
        <!-- Si aceptó los términos y cuándo; releerlos y el video (ADR-084) -->
        <app-terminos-card ladoDatos />
        <section ladoDatos class="fa-card">
          <h3>Accesos</h3>
          <div class="fa-accesos">
            <a class="fa-btn" routerLink="/agenda"><i class="pi pi-calendar"></i> Agenda</a>
            <a class="fa-btn" routerLink="/permisos"><i class="pi pi-inbox"></i> Solicitudes</a>
            <a class="fa-btn fa-btn-verde" href="#celular"><i class="pi pi-mobile"></i> Celular para marcar</a>
            <a class="fa-btn" routerLink="/app"><i class="pi pi-download"></i> Instalar la app</a>
          </div>
        </section>

        <div class="perfil-v2">
          <app-ficha-trabajador [sinCabecera]="true" (guardada)="cargarFicha()" />
          <!-- Si marca desde el celular: desde cuál y si hay un cambio pedido (ADR-066) -->
          <div id="celular" class="fa-card fa-celular">
            <app-celular-persona [empleadoId]="empleadoId" modo="propio" />
          </div>
        </div>
      </app-ficha-asistencia>
      </div>

      <p-dialog header="Encuadrar la foto" [visible]="encuadrando() !== null" (visibleChange)="!$event && cancelarEncuadre()" [modal]="true" [draggable]="false" appendTo="body" [style]="{ width: '26rem', maxWidth: '94vw' }">
        @if (encuadrando(); as en) {
          <p class="text-gx-muted mb-3 text-sm">Arrastra la foto para centrar la cara y acércala si hace falta. Así se va a ver en la barra, el Inicio y el tablón.</p>
          <app-encuadre-foto [src]="en.src" [(valor)]="valorEncuadre" [cuadrado]="true" />
        }
        <ng-template #footer>
          <p-button label="Cancelar" severity="secondary" [text]="true" (onClick)="cancelarEncuadre()" />
          <p-button label="Usar esta foto" icon="pi pi-check" [loading]="subiendoFoto()" (onClick)="aplicarEncuadre()" />
        </ng-template>
      </p-dialog>
    } @else if (cargando()) {
      <div class="gx-card text-gx-muted py-12 text-center">Cargando…</div>
    } @else {
      <div class="perfil-v2">
        <app-ficha-trabajador />
      </div>
    }
  `,
})
export class MiPerfil implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly toast = inject(MessageService);

  readonly empleadoId = this.auth.usuario()?.empleadoId ?? null;
  /** Los meses anteriores los ve RR.HH. (ADR-076): sin `asistencia.historial`, solo el mes en curso. */
  readonly desdeMinimo = this.auth.tiene('asistencia.historial') ? null : primerDiaDelMes();
  /** Sin `vacaciones.ver` (ADR-110) la ficha no dice el saldo ni lo tomado. */
  readonly verVacaciones = this.auth.tiene('vacaciones.ver');

  readonly emp = signal<EmpleadoReporteDto | null>(null);
  readonly cargando = signal(true);
  readonly desde = signal(primerDiaDelMes());
  readonly hasta = signal(hoy());
  private readonly ficha = signal<MiFichaDto | null>(null);
  /** La foto vino del ERP: se cambia allá. */
  readonly fotoDelErp = computed(() => this.ficha()?.erp?.camposBloqueados?.includes('foto') ?? false);
  readonly cargo = computed(() => this.ficha()?.ficha?.cargo ?? null);
  readonly reportaA = computed(() => this.ficha()?.jefeDirecto?.nombres ?? null);
  readonly activo = computed(() => this.ficha()?.activo ?? true);
  readonly ingreso = computed(() => this.ficha()?.ficha?.fechaIngreso?.slice(0, 10) ?? null);
  readonly telefono = computed(() => this.ficha()?.ficha?.telefono ?? null);
  readonly correo = computed(() => this.ficha()?.ficha?.emailCorporativo ?? this.ficha()?.ficha?.emailPersonal ?? null);
  /** El saldo sin duodécimas (Total días menos lo prestado), si la API lo manda (ADR-106). */
  readonly saldoVacacion = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    if (!this.empleadoId) return;
    const qp = this.route.snapshot.queryParamMap;
    const desde = qp.get('desde');
    const hasta = qp.get('hasta');
    if (desde && hasta && (!this.desdeMinimo || desde >= this.desdeMinimo)) {
      this.desde.set(desde);
      this.hasta.set(hasta);
    }
    void this.cargarFicha();
    void this.cargarSaldo();
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const r = await this.api.get<{ vinculado: boolean; empleado: EmpleadoReporteDto | null }>('/mi-asistencia', { desde: this.desde(), hasta: this.hasta() });
      this.emp.set(r.empleado);
    } catch {
      this.emp.set(null);
    } finally {
      this.cargando.set(false);
    }
  }

  /** El cargo, a quién reporta y lo de "De un vistazo". */
  async cargarFicha(): Promise<void> {
    try {
      this.ficha.set(await this.api.get<MiFichaDto>('/mi-ficha'));
    } catch {
      this.ficha.set(null);
    }
  }

  private async cargarSaldo(): Promise<void> {
    try {
      const v = await this.api.get<MisVacacionesDto>('/vacaciones/mias');
      const a = v.vinculado ? saldoActivo(v) : null;
      if (a) {
        const n = a.saldo;
        this.saldoVacacion.set(Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));
      }
    } catch {
      this.saldoVacacion.set(null);
    }
  }

  async cambiarRango(r: { desde: string; hasta: string }): Promise<void> {
    this.desde.set(r.desde);
    this.hasta.set(r.hasta);
    void this.router.navigate([], { relativeTo: this.route, queryParams: { desde: r.desde, hasta: r.hasta }, queryParamsHandling: 'merge', replaceUrl: true });
    await this.cargar();
  }

  fechaCorta(iso: string): string {
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  }

  /** "2 años y 11 meses" desde el ingreso hasta hoy. */
  antiguedad(iso: string): string {
    const d = new Date(`${iso}T12:00:00`);
    const h = new Date();
    let meses = (h.getFullYear() - d.getFullYear()) * 12 + (h.getMonth() - d.getMonth());
    if (h.getDate() < d.getDate()) meses--;
    const a = Math.floor(meses / 12);
    const m = meses % 12;
    const partes = [];
    if (a) partes.push(`${a} ${a === 1 ? 'año' : 'años'}`);
    if (m || !a) partes.push(`${m} ${m === 1 ? 'mes' : 'meses'}`);
    return partes.join(' y ');
  }

  // ---- la foto, con encuadre (lo mismo que en la ficha y en la página de la persona) ----
  readonly subiendoFoto = signal(false);
  readonly encuadrando = signal<{ src: string; imagen: HTMLImageElement } | null>(null);
  valorEncuadre = { x: 0, y: 0, zoom: 1 };

  async elegirFoto(evento: Event): Promise<void> {
    const input = evento.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    if (!archivo) return;
    try {
      const imagen = await cargarImagen(archivo);
      this.valorEncuadre = { x: 0, y: 0, zoom: 1 };
      this.encuadrando.set({ src: imagen.src, imagen });
    } catch {
      this.toast.add({ severity: 'error', summary: 'No se pudo leer la imagen' });
    }
  }

  cancelarEncuadre(): void {
    this.encuadrando.set(null);
  }

  async aplicarEncuadre(): Promise<void> {
    const en = this.encuadrando();
    if (!en || this.subiendoFoto()) return;
    this.subiendoFoto.set(true);
    try {
      const dataUrl = recortarConEncuadre(en.imagen, this.valorEncuadre, 512);
      const r = await this.api.put<{ fotoUrl: string }>('/mi-ficha/foto', { mime: 'image/jpeg', base64: dataUrl.split(',')[1] ?? '' });
      this.auth.usuario.update((u) => (u ? { ...u, fotoUrl: r.fotoUrl } : u));
      this.encuadrando.set(null);
      this.toast.add({ severity: 'success', summary: 'Foto actualizada', detail: 'Ya se ve en la barra, el Inicio y el tablón.' });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo subir la foto', detail: e instanceof HttpErrorResponse ? e.error?.message : undefined });
    } finally {
      this.subiendoFoto.set(false);
    }
  }
}

function hoy(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function primerDiaDelMes(): string {
  return `${hoy().slice(0, 7)}-01`;
}
