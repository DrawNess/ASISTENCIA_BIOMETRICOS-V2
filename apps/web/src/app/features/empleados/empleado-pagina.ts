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
  imports: [RouterLink, RouterLinkActive, RouterOutlet, FormsModule, ButtonModule, DialogModule, SelectModule, Avatar, EncuadreFoto],
  template: `
    <div class="perfil-v2">
      <a class="ep-volver" routerLink="/empleados"><i class="pi pi-arrow-left"></i> Empleados</a>
      <section class="pf-card ep-cab">
        @if (gestiona) {
          <!-- Lo rápido (2026-10-20): estado, sucursal y área sin entrar a las pestañas -->
          <button type="button" class="ep-rapido" title="Editar datos rápidos: estado, sucursal y área" aria-label="Editar datos rápidos" (click)="abrirRapido()"><i class="pi pi-pencil"></i></button>
        }
        @if (ficha(); as d) {
          @let f = d.ficha;
          <div class="ep-arriba">
            <div class="ep-foto">
              <app-avatar [nombre]="d.nombre" [fotoUrl]="f?.fotoUrl ?? null" [tam]="96" />
              @if (puedeFoto) {
                <label class="ep-cambiar-foto">
                  <i class="pi" [class.pi-camera]="!subiendoFoto()" [class.pi-spinner]="subiendoFoto()" [class.pi-spin]="subiendoFoto()"></i>
                  {{ f?.fotoUrl ? 'Cambiar foto' : 'Subir foto' }}
                  <input type="file" accept="image/jpeg,image/png,image/webp" class="hidden" aria-label="Subir foto" (change)="elegirFoto($event)" [disabled]="subiendoFoto()" />
                </label>
              }
            </div>
            <div class="ep-texto">
              <h1 class="ep-nombre">{{ bonito(d.nombre) }}</h1>
              <div class="ep-linea">
                <span class="ep-estado" [class.ep-estado-ok]="d.activo"><i></i>{{ d.activo ? 'Activo' : 'Inactivo' }}</span>
                @if (f?.ci) {
                  <span>CI <b>{{ f?.ci }}</b></span>
                }
                <span>ID biométrico <b>{{ d.pin }}</b></span>
                @if (d.erp?.empleado; as erp) {
                  <span>ERP <b>{{ erp }}</b></span>
                }
                @if (porValidar().length) {
                  <span class="ep-aviso" [title]="'Falta: ' + porValidar().join(', ')">Datos por completar</span>
                }
              </div>
              <div class="ep-sub">
                @if (f?.cargo) {
                  <strong>{{ f?.cargo }}</strong>
                }
                @if (d.area) {
                  <span class="pf-area"><i [style.background]="d.area.color ?? '#d8dee4'"></i>{{ d.area.nombre }}</span>
                }
                <span>{{ bonito(d.sucursal.nombre || d.sucursal.codigo) }}</span>
                @if (d.jefeDirecto; as jd) {
                  <span class="ep-jefe">Reporta a <b>{{ jd.nombres }}</b></span>
                }
              </div>
              <div class="ep-datos">
                <div class="ep-dato">
                  <span>Ingreso</span>
                  @if (f?.fechaIngreso; as fi) {
                    <b>{{ fechaCorta(fi) }}</b>
                    <small>{{ antiguedad(fi) }}</small>
                  } @else {
                    <b class="ep-vacio">Sin registrar</b>
                  }
                </div>
                <div class="ep-dato">
                  <span>Teléfono</span>
                  <b [class.ep-vacio]="!f?.telefono">{{ f?.telefono || 'Sin registrar' }}</b>
                </div>
                <div class="ep-dato">
                  <span>Correo</span>
                  @if (f?.emailCorporativo || f?.emailPersonal; as mail) {
                    <a [href]="'mailto:' + mail">{{ mail }}</a>
                  } @else {
                    <b class="ep-vacio">Sin registrar</b>
                  }
                </div>
                @if (verVacaciones) {
                  <div class="ep-dato">
                    <span>Vacación</span>
                    @if (vac(); as v) {
                      @if (v.resumen.fechaIngreso) {
                        <b [class.pf-malo]="v.resumen.saldoConDuodecimas < 0">{{ dias(v.resumen.saldoConDuodecimas) }} {{ v.resumen.saldoConDuodecimas === 1 ? 'día' : 'días' }}</b>
                        <small>saldo con duodécimas</small>
                      } @else {
                        <b class="ep-vacio">Sin fecha de ingreso</b>
                      }
                    } @else {
                      <b class="ep-vacio">…</b>
                    }
                  </div>
                }
              </div>
            </div>
            <div class="ep-lado">
              @if (requisitos(); as r) {
                <div class="ep-anillo" [attr.aria-label]="'Expediente al ' + porcentaje(r) + '%'">
                  <svg viewBox="0 0 36 36" aria-hidden="true">
                    <circle cx="18" cy="18" r="15.5" fill="none" stroke="#e6ebf3" stroke-width="3.5" />
                    @if (porcentaje(r) > 0) {
                      <circle cx="18" cy="18" r="15.5" fill="none" [attr.stroke]="porcentaje(r) >= 100 ? '#3fa34d' : '#0b4db5'" stroke-width="3.5" stroke-linecap="round" [attr.stroke-dasharray]="porcentaje(r) * 0.9738 + ' 97.38'" transform="rotate(-90 18 18)" />
                    }
                  </svg>
                  <div class="ep-anillo-texto"><b>{{ porcentaje(r) }}%</b><span>expediente</span></div>
                </div>
                <span class="ep-lado-nota">{{ r.recibidos }} de {{ r.total }} {{ r.total === 1 ? 'requisito recibido' : 'requisitos recibidos' }}</span>
              }
              <div class="ep-lado-btns">
                @if (verKardex) {
                  <a class="pf-btn" [routerLink]="['kardex']"><i class="pi pi-print"></i> Kardex</a>
                }
                @if (verVacaciones) {
                  <a class="pf-btn" [routerLink]="['actas', 'vacaciones']"><i class="pi pi-file"></i> Acta de vacaciones</a>
                }
                @if (apruebaHoras) {
                  <a class="pf-btn" [routerLink]="['actas', 'horas-extra']" [queryParams]="{ desde: mesActual, hasta: mesActual }"><i class="pi pi-file"></i> Acta de horas extra</a>
                }
              </div>
            </div>
          </div>
        } @else {
          <div class="ep-arriba">
            <div class="ep-texto"><h1 class="ep-nombre">{{ cargando() ? 'Cargando…' : 'No se encontró a la persona' }}</h1></div>
          </div>
        }
        <nav class="ep-tabs" aria-label="Secciones de la persona">
          @for (t of pestanas(); track t.ruta) {
            <a class="ep-tab" [routerLink]="[t.ruta]" routerLinkActive="ep-tab-activa"><i class="pi {{ t.icono }}"></i>{{ t.label }}</a>
          }
        </nav>
      </section>
      <router-outlet (activate)="alActivar($event)" />
    </div>

    <!-- Datos rápidos: lo que manda el equipo y RR.HH. corrige a menudo -->
    <p-dialog header="Datos rápidos" styleClass="vc-dialogo" [visible]="rapido() !== null" (visibleChange)="!$event && rapido.set(null)" [modal]="true" [draggable]="false" appendTo="body" [style]="{ width: '26rem', maxWidth: '94vw' }">
      @if (rapido(); as r) {
        <div class="flex flex-col gap-4">
          <label class="vc-campo">
            <span>Estado</span>
            <p-select appendTo="body" [options]="estados" optionLabel="label" optionValue="value" [ngModel]="r.activo" (ngModelChange)="r.activo = $event" styleClass="w-full" />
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
  readonly estados = [
    { label: 'Activo: sigue en la empresa', value: true },
    { label: 'Inactivo: ya no está', value: false },
  ];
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
      await this.api.patch(`/empleados/${this.id()}`, { activo: r.activo, sucursalId: r.sucursalId, areaId: r.areaId });
      this.rapido.set(null);
      this.toast.add({ severity: 'success', summary: 'Guardado', detail: r.activo ? 'Sigue activo' : 'Marcado como inactivo' });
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
