import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { MessageService } from 'primeng/api';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { DialogModule } from 'primeng/dialog';
import { SelectModule } from 'primeng/select';
import { ApiService, type AreaDto, type EmpleadoDto, type SucursalDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Avatar } from '../../core/avatar';
import { EncuadreFoto } from '../anuncios/encuadre-foto';
import { CENTRADO, type Encuadre } from '../anuncios/formato-anuncio';
import { cargarImagen, recortarConEncuadre } from '../perfil/ficha-trabajador';
import type { Requisitos } from '../kardex/requisitos';
import type { DetalleVacacionDto } from '../vacaciones/vacaciones-modelo';
import { TerminosCard } from '../terminos/terminos-card';
import { EquipoPersona } from './equipo-persona';
import { bonito, type FichaPersona } from './persona-modelo';

interface Pestana {
  ruta: string;
  label: string;
  icono: string;
}

/**
 * La página de una persona para RR.HH. (2026-10-20, ADR-079; el usuario mostró la del ERP: "algo
 * como esto, pero con lo nuestro"): arriba quién es (foto, nombre, estado · CI · ID biométrico ·
 * ERP, cargo · área · sucursal, ingreso, teléfono, correo, saldo de vacaciones y cuánto del
 * expediente tiene) y pestañas, cada una con su detalle: Resumen, Ficha, Vacaciones, Descuentos,
 * Kardex, Horario y Equipo biométrico. Cada pestaña es una ruta hija (/empleados/:id/...).
 */
@Component({
  selector: 'app-empleado-pagina',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, FormsModule, ButtonModule, DialogModule, SelectModule, Avatar, EncuadreFoto, TerminosCard],
  template: `
    <!-- Propuesta A (2026-10-21, ADR-081): la persona y lo de un vistazo a la izquierda, las pestañas a la derecha -->
    <div class="fa-pagina perfil-v2">
      <a class="ep-volver" routerLink="/empleados"><i class="pi pi-arrow-left"></i> Empleados</a>
      <div class="asistencia-v2 fa">
        <aside class="fa-lado">
          @if (ficha(); as d) {
            @let f = d.ficha;
            <section class="fa-card fa-persona">
              <app-avatar [nombre]="d.nombre" [fotoUrl]="f?.fotoUrl ?? null" [tam]="84" />
              @if (puedeFoto && !d.erp?.camposBloqueados?.includes('foto')) {
                <label class="fa-lnk fa-cambiar-foto">
                  <i class="pi" [class.pi-camera]="!subiendoFoto()" [class.pi-spinner]="subiendoFoto()" [class.pi-spin]="subiendoFoto()"></i>
                  {{ f?.fotoUrl ? 'Cambiar foto' : 'Subir foto' }}
                  <input type="file" accept="image/jpeg,image/png,image/webp" class="hidden" aria-label="Subir foto" (change)="elegirFoto($event)" [disabled]="subiendoFoto()" />
                </label>
              }
              <h2>{{ bonito(d.nombre) }}</h2>
              @if (f?.cargo) {<p class="fa-cargo">{{ f?.cargo }}</p>}
              <p>{{ d.area?.nombre ?? 'Sin área' }} · {{ bonito(d.sucursal.nombre || d.sucursal.codigo) }} · ID {{ d.pin }}</p>
              @if (d.jefeDirecto; as jd) {<p class="fa-reporta"><i class="pi pi-arrow-up"></i> Reporta a {{ jd.nombres }}</p>}
            </section>

            <section class="fa-card">
              <div class="fa-card-cab">
                <h3>De un vistazo</h3>
                @if (gestiona) {
                  <button type="button" class="fa-lnk" title="Editar datos rápidos: estado, sucursal y área" (click)="abrirRapido()"><i class="pi pi-pencil"></i> Editar</button>
                }
              </div>
              <ul class="fa-lista">
                <li><i class="pi pi-circle-fill fa-ico" [class.fa-ico-verde]="d.activo" [class.fa-ico-gris]="!d.activo" style="font-size: 9px"></i><span>Estado</span><b>{{ d.activo ? 'Activo' : 'Inactivo' }}</b></li>
                @if (f?.ci) {<li><i class="pi pi-id-card fa-ico"></i><span>Carnet</span><b>{{ f?.ci }}</b></li>}
                @if (d.erp?.empleado; as erp) {<li><i class="pi pi-link fa-ico"></i><span>ERP</span><b>{{ erp }}</b></li>}
                @if (f?.fechaIngreso; as fi) {
                  <li><i class="pi pi-calendar fa-ico"></i><span>Ingreso</span><b>{{ fechaCorta(fi) }}</b></li>
                  <li><i class="pi pi-history fa-ico"></i><span>Antigüedad</span><b>{{ antiguedadCorta(fi) }}</b></li>
                } @else {
                  <li class="fa-apagado"><i class="pi pi-calendar fa-ico"></i><span>Ingreso</span><b>Sin registrar</b></li>
                }
                <li [class.fa-apagado]="!f?.telefono"><i class="pi pi-phone fa-ico"></i><span>Teléfono</span><b>{{ f?.telefono || 'Sin registrar' }}</b></li>
                @if (f?.emailCorporativo || f?.emailPersonal; as mail) {
                  <li><i class="pi pi-envelope fa-ico"></i><span>Correo</span><b class="fa-mail"><a [href]="'mailto:' + mail">{{ mail }}</a></b></li>
                } @else {
                  <li class="fa-apagado"><i class="pi pi-envelope fa-ico"></i><span>Correo</span><b>Sin registrar</b></li>
                }
                @if (verVacaciones) {
                  @if (vac(); as v) {
                    @if (v.resumen.fechaIngreso) {
                      <li><i class="pi pi-sun fa-ico"></i><span>Saldo de vacaciones</span><b [class.fa-neg]="v.resumen.saldo < 0">{{ dias(v.resumen.saldo) }} {{ v.resumen.saldo === 1 ? 'día' : 'días' }}</b></li>
                    }
                  }
                }
                @if (requisitos(); as r) {
                  <li><i class="pi pi-folder fa-ico"></i><span>Expediente</span><b>{{ r.recibidos }} de {{ r.total }}</b></li>
                }
              </ul>
              @if (requisitos(); as r) {
                <i class="fa-barra-kpi" [title]="'Expediente al ' + porcentaje(r) + ' %'"><i [style.width.%]="porcentaje(r)" [style.background]="porcentaje(r) >= 100 ? '#3fa34d' : null"></i></i>
              }
              @if (porValidar().length) {
                <p class="fa-nota fa-nota-falta"><i class="pi pi-exclamation-circle fa-ico-naranja"></i> Falta: {{ porValidar().join(', ') }}</p>
              }
            </section>

            <!-- Si aceptó los términos y cuándo (ADR-084); solo con fichas.gestionar -->
            <app-terminos-card [empleadoId]="d.id" />

            @if (verKardex || verVacaciones || apruebaHoras) {
              <section class="fa-card">
                <h3>Accesos</h3>
                <div class="fa-accesos">
                  @if (verKardex) {<a class="fa-btn" [routerLink]="['kardex']"><i class="pi pi-print"></i> Kardex</a>}
                  @if (verVacaciones) {<a class="fa-btn" [routerLink]="['actas', 'vacaciones']"><i class="pi pi-file"></i> Acta de vacaciones</a>}
                  @if (apruebaHoras) {<a class="fa-btn" [routerLink]="['actas', 'horas-extra']" [queryParams]="{ desde: mesActual, hasta: mesActual }"><i class="pi pi-file"></i> Acta de horas extra</a>}
                </div>
              </section>
            }
          } @else {
            <section class="fa-card fa-persona"><h2>{{ cargando() ? 'Cargando…' : 'No se encontró a la persona' }}</h2></section>
          }
        </aside>
        <div class="fa-principal">
          <div class="fa-barra">
            <nav class="fa-apartados" aria-label="Secciones de la persona">
              @for (t of pestanas(); track t.ruta) {
                <a [routerLink]="[t.ruta]" routerLinkActive="fa-activo"><i class="pi {{ t.icono }}"></i>{{ t.label }}</a>
              }
            </nav>
          </div>
          <router-outlet (activate)="alActivar($event)" />
        </div>
      </div>
    </div>

    <!-- Datos rápidos: lo que manda el equipo y RR.HH. corrige a menudo -->
    <p-dialog header="Datos rápidos" styleClass="vc-dialogo" [visible]="rapido() !== null" (visibleChange)="!$event && rapido.set(null)" [modal]="true" [draggable]="false" appendTo="body" [style]="{ width: '26rem', maxWidth: '94vw' }">
      @if (rapido(); as r) {
        <div class="flex flex-col gap-4">
          <label class="vc-campo">
            <span>Estado</span>
            <p-select appendTo="body" [options]="estados()" optionLabel="label" optionValue="value" [ngModel]="r.activo" (ngModelChange)="r.activo = $event" styleClass="w-full" />
          </label>
          <label class="vc-campo">
            <span>Sucursal</span>
            <p-select appendTo="body" [options]="sucursales()" optionLabel="nombre" optionValue="id" [ngModel]="r.sucursalId" (ngModelChange)="r.sucursalId = $event" placeholder="Elegir" styleClass="w-full" />
          </label>
          <label class="vc-campo">
            <span>Área</span>
            <p-select appendTo="body" [options]="areas()" optionLabel="nombre" optionValue="id" [showClear]="true" [ngModel]="r.areaId" (ngModelChange)="r.areaId = $event" placeholder="Sin área" styleClass="w-full" />
          </label>
          <p class="text-gx-muted m-0 text-xs">Lo demás (nombre en el equipo, equipo habitual, observaciones) está en la pestaña Equipo biométrico; lo de la ficha, en Ficha.</p>
        </div>
      }
      <ng-template #footer>
        <p-button label="Cancelar" severity="secondary" [text]="true" [disabled]="guardandoRapido()" (onClick)="rapido.set(null)" />
        <p-button label="Guardar" icon="pi pi-check" [loading]="guardandoRapido()" (onClick)="guardarRapido()" />
      </ng-template>
    </p-dialog>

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
  `,
})
export class EmpleadoPagina {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);
  private readonly route = inject(ActivatedRoute);

  readonly id = signal(0);
  readonly ficha = signal<FichaPersona | null>(null);
  readonly vac = signal<DetalleVacacionDto | null>(null);
  readonly requisitos = signal<Requisitos | null>(null);
  readonly cargando = signal(true);

  readonly verVacaciones = this.auth.tiene('vacaciones.gestionar');
  readonly verKardex = this.auth.tiene('kardex.ver');
  /** Estado, sucursal y área los cambia quien gestiona empleados. */
  readonly gestiona = this.auth.tiene('empleados.gestionar');

  // ---- datos rápidos ----
  readonly rapido = signal<{ activo: boolean; sucursalId: number | undefined; areaId: number | null } | null>(null);
  readonly guardandoRapido = signal(false);
  readonly sucursales = signal<SucursalDto[]>([]);
  readonly areas = signal<AreaDto[]>([]);
  /** Con la persona en el ERP, la baja se registra allá: aquí solo se suspende el acceso (ADR-131). */
  readonly estados = computed(() =>
    this.ficha()?.erp
      ? [
          { label: 'Activo: sigue en la empresa', value: true },
          { label: 'Suspender acceso (la baja se registra en el ERP)', value: false },
        ]
      : [
          { label: 'Activo: sigue en la empresa', value: true },
          { label: 'Inactivo: ya no está', value: false },
        ],
  );
  /** La foto de otra persona la cambia quien gestiona fichas. */
  readonly puedeFoto = this.auth.tiene('fichas.gestionar');
  /** El acta de horas extra la arma quien las aprueba (RR.HH.). */
  readonly apruebaHoras = this.auth.tiene('permisos.gestionar');
  readonly mesActual = new Date().toISOString().slice(0, 7);

  readonly pestanas = computed<Pestana[]>(() =>
    [
      { ruta: 'resumen', label: 'Resumen', icono: 'pi-th-large', ver: true },
      { ruta: 'ficha', label: 'Ficha', icono: 'pi-id-card', ver: true },
      { ruta: 'vacaciones', label: 'Vacaciones', icono: 'pi-sun', ver: this.verVacaciones },
      { ruta: 'descuentos', label: 'Descuentos', icono: 'pi-minus-circle', ver: this.auth.tiene('descuentos.gestionar') },
      { ruta: 'kardex', label: 'Kardex', icono: 'pi-book', ver: this.verKardex },
      { ruta: 'horario', label: 'Horario', icono: 'pi-clock', ver: this.auth.tiene('empleados.gestionar') },
      { ruta: 'equipo', label: 'Equipo biométrico', icono: 'pi-desktop', ver: this.auth.tiene('empleados.gestionar') },
    ].filter((t) => t.ver),
  );

  /** Lo que falta en la ficha para darla por validada (como "Datos por validar" del ERP). */
  readonly porValidar = computed(() => {
    const d = this.ficha();
    if (!d) return [];
    const f = d.ficha ?? {};
    // Lo que manda el ERP o vive solo allá no se completa aquí (ADR-047, ADR-055)
    const delErp = (campo: string) => (d.erp?.camposSoloErp?.includes(campo) || d.erp?.camposBloqueados?.includes(campo)) ?? false;
    const faltan: string[] = [];
    if (!f.ci && !delErp('ci')) faltan.push('CI');
    if (!f.fechaNacimiento && !delErp('fechaNacimiento')) faltan.push('fecha de nacimiento');
    if (!f.fechaIngreso && !delErp('fechaIngreso')) faltan.push('fecha de ingreso');
    if (!f.cargo && !delErp('cargo')) faltan.push('cargo');
    if (!f.telefono && !delErp('telefono')) faltan.push('teléfono');
    return faltan;
  });

  // ---- la foto, con encuadre (lo mismo que en la ficha) ----
  readonly subiendoFoto = signal(false);
  readonly encuadrando = signal<{ imagen: HTMLImageElement; src: string } | null>(null);
  valorEncuadre: Encuadre = CENTRADO;

  readonly bonito = bonito;

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((p) => {
      const id = Number(p.get('id'));
      if (id && id !== this.id()) {
        this.id.set(id);
        void this.cargar();
      }
    });
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    const id = this.id();
    try {
      this.ficha.set(await this.api.get<FichaPersona>(`/empleados/${id}/ficha`));
    } catch {
      this.ficha.set(null);
    } finally {
      this.cargando.set(false);
    }
    if (this.verVacaciones) {
      void this.api
        .get<DetalleVacacionDto>(`/vacaciones/${id}`)
        .then((v) => this.vac.set(v))
        .catch(() => this.vac.set(null));
    }
    void this.api
      .get<Requisitos>(`/empleados/${id}/requisitos`)
      .then((r) => this.requisitos.set(r))
      .catch(() => this.requisitos.set(null));
  }

  async abrirRapido(): Promise<void> {
    const id = this.id();
    try {
      const [e, sucursales, areas] = await Promise.all([
        this.api.get<EmpleadoDto>(`/empleados/${id}`),
        this.sucursales().length ? Promise.resolve(this.sucursales()) : this.api.get<SucursalDto[]>('/sucursales'),
        this.areas().length ? Promise.resolve(this.areas()) : this.api.get<AreaDto[]>('/areas'),
      ]);
      this.sucursales.set(sucursales);
      this.areas.set(areas);
      this.rapido.set({ activo: e.activo, sucursalId: e.sucursalId ?? sucursales.find((s) => s.codigo === e.sucursal.codigo)?.id, areaId: e.area?.id ?? null });
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo abrir', detail: mensaje(e) });
    }
  }

  async guardarRapido(): Promise<void> {
    const r = this.rapido();
    if (!r || this.guardandoRapido()) return;
    this.guardandoRapido.set(true);
    try {
      const { cuentaCerrada, suspendido } = await this.api.patch<{ cuentaCerrada: string | null; suspendido?: boolean }>(`/empleados/${this.id()}`, {
        activo: r.activo,
        sucursalId: r.sucursalId,
        areaId: r.areaId,
      });
      this.rapido.set(null);
      const inactivo = suspendido
        ? `Acceso suspendido${cuentaCerrada ? `: su cuenta ${cuentaCerrada} quedó bloqueada` : ' (no tenía cuenta abierta)'}. La baja se registra en el ERP.`
        : cuentaCerrada
          ? `Marcado como inactivo. Su cuenta ${cuentaCerrada} quedó bloqueada`
          : 'Marcado como inactivo';
      this.toast.add({ severity: 'success', summary: 'Guardado', detail: r.activo ? 'Sigue activo' : inactivo });
      await this.cargar();
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo guardar', detail: mensaje(e) });
    } finally {
      this.guardandoRapido.set(false);
    }
  }

  /** La pestaña del equipo cambia área y estado: la cabecera se vuelve a leer. */
  alActivar(c: unknown): void {
    if (c instanceof EquipoPersona) c.cambiado.subscribe(() => void this.cargar());
  }

  porcentaje(r: Requisitos): number {
    const base = r.total - r.noAplica;
    return base > 0 ? Math.round((r.recibidos / base) * 100) : 100;
  }

  dias(n: number): string {
    return n.toLocaleString('es-BO', { maximumFractionDigits: 2 });
  }

  /** "2026-10-14" → "14/10/2026". */
  fechaCorta(iso: string): string {
    return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  }

  /** "4 años, 9 meses, 7 días", como lo muestra el ERP. */
  /** "7 años y 6 meses": sin los días, para la columna de un vistazo. */
  antiguedadCorta(iso: string): string {
    return this.antiguedad(iso).replace(/,\s*\d+\s+d[ií]as?$/, '').replace(/^(\d+ años?), (\d+ mes(?:es)?)$/, '$1 y $2');
  }

  antiguedad(iso: string): string {
    const desde = new Date(`${iso.slice(0, 10)}T12:00:00`);
    const hoy = new Date();
    let anios = hoy.getFullYear() - desde.getFullYear();
    let meses = hoy.getMonth() - desde.getMonth();
    let dias = hoy.getDate() - desde.getDate();
    if (dias < 0) {
      meses--;
      dias += new Date(hoy.getFullYear(), hoy.getMonth(), 0).getDate();
    }
    if (meses < 0) {
      anios--;
      meses += 12;
    }
    if (anios < 0) return 'todavía no ingresa';
    const partes = [];
    if (anios) partes.push(`${anios} ${anios === 1 ? 'año' : 'años'}`);
    if (meses) partes.push(`${meses} ${meses === 1 ? 'mes' : 'meses'}`);
    partes.push(`${dias} ${dias === 1 ? 'día' : 'días'}`);
    return partes.join(', ');
  }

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
      this.toast.add({ severity: 'error', summary: 'No se pudo leer la imagen', detail: mensaje(e) });
    }
  }

  async aplicarEncuadre(): Promise<void> {
    const en = this.encuadrando();
    if (!en || this.subiendoFoto()) return;
    this.subiendoFoto.set(true);
    try {
      const dataUrl = recortarConEncuadre(en.imagen, this.valorEncuadre, 512);
      const r = await this.api.put<{ fotoUrl: string }>(`/empleados/${this.id()}/foto`, { mime: 'image/jpeg', base64: dataUrl.split(',')[1] ?? '' });
      this.ficha.update((d) => (d ? { ...d, ficha: { ...(d.ficha ?? {}), fotoUrl: r.fotoUrl } } : d));
      this.cancelarEncuadre();
      this.toast.add({ severity: 'success', summary: 'Foto actualizada' });
    } catch (e) {
      this.toast.add({ severity: 'error', summary: 'No se pudo subir la foto', detail: mensaje(e) });
    } finally {
      this.subiendoFoto.set(false);
    }
  }

  cancelarEncuadre(): void {
    const en = this.encuadrando();
    if (en) URL.revokeObjectURL(en.src);
    this.encuadrando.set(null);
  }
}

function mensaje(e: unknown): string {
  return e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : 'Algo salió mal';
}
