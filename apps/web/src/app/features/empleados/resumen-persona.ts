import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MessageService } from 'primeng/api';
import { TextareaModule } from 'primeng/textarea';
import { ApiService, type EmpleadoDto } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import type { AsignacionDto } from '../../core/horarios.types';
import type { Requisitos } from '../kardex/requisitos';
import { bonito, fechaLarga, type FichaPersona } from './persona-modelo';

interface Pendiente {
  texto: string;
  pestana: string | null;
}

/**
 * La pestaña "Resumen" de la página de una persona (2026-10-20, ADR-079), como la del ERP pero con
 * lo nuestro: los datos personales y laborales de un vistazo, qué falta para completar el
 * expediente (con "Completar" a la pestaña que corresponde) y las observaciones de RR.HH. (las del
 * equipo biométrico, que ya existían).
 */
@Component({
  selector: 'app-resumen-persona',
  imports: [FormsModule, RouterLink, TextareaModule],
  template: `
    <div class="rs-grid">
      <section class="pf-card pf-seccion">
        <header class="pf-seccion-cab"><h2 class="pf-h2">Datos personales y laborales</h2></header>
        @if (ficha(); as d) {
          @let f = d.ficha ?? {};
          <div class="rs-datos">
            <div class="pf-dato">
              <span class="pf-k">Nacimiento</span>
              @if (f.fechaNacimiento; as n) {
                <span class="pf-v">{{ fechaLarga(n) }}</span>
                <span class="pf-k">{{ edad(n) }}</span>
              } @else {
                <span class="pf-v pf-v-vacio">Sin registrar</span>
              }
            </div>
            <div class="pf-dato">
              <span class="pf-k">Ingreso</span>
              @if (f.fechaIngreso; as fi) {
                <span class="pf-v">{{ fechaLarga(fi) }}</span>
                <span class="pf-k">{{ antiguedad(fi) }}</span>
              } @else {
                <span class="pf-v pf-v-vacio">Sin registrar</span>
              }
            </div>
            <div class="pf-dato"><span class="pf-k">Cargo</span><span class="pf-v" [class.pf-v-vacio]="!f.cargo">{{ f.cargo || 'Sin registrar' }}</span></div>
            <div class="pf-dato"><span class="pf-k">Tipo de contrato</span><span class="pf-v" [class.pf-v-vacio]="!f.tipoContrato">{{ f.tipoContrato || 'Sin registrar' }}</span></div>
            <div class="pf-dato"><span class="pf-k">Área</span><span class="pf-v" [class.pf-v-vacio]="!d.area">{{ d.area?.nombre || 'Sin área' }}</span></div>
            <div class="pf-dato"><span class="pf-k">Sucursal</span><span class="pf-v">{{ bonito(d.sucursal.nombre || d.sucursal.codigo) }}</span></div>
            <div class="pf-dato">
              <span class="pf-k">Reporta a</span>
              @if (d.jefeDirecto; as j) {
                <span class="pf-v">{{ j.nombres }}</span>
                <span class="pf-k">{{ j.via }}</span>
              } @else {
                <span class="pf-v pf-v-vacio">Nadie según el organigrama</span>
              }
            </div>
            <div class="pf-dato">
              <span class="pf-k">Le aprueba los permisos</span>
              @if (d.aprueba; as a) {
                <span class="pf-v">{{ a.nombres }}</span>
                <span class="pf-k">{{ a.via }}</span>
              } @else {
                <span class="pf-v pf-v-vacio">Nadie todavía</span>
              }
            </div>
            <div class="pf-dato"><span class="pf-k">Carnet de identidad</span><span class="pf-v" [class.pf-v-vacio]="!f.ci">{{ f.ci || 'Sin registrar' }}</span></div>
            <div class="pf-dato"><span class="pf-k">Teléfono</span><span class="pf-v" [class.pf-v-vacio]="!f.telefono">{{ f.telefono || 'Sin registrar' }}</span></div>
            <div class="pf-dato"><span class="pf-k">Dirección</span><span class="pf-v" [class.pf-v-vacio]="!f.direccion">{{ f.direccion || 'Sin registrar' }}</span></div>
            <div class="pf-dato"><span class="pf-k">Correo personal</span><span class="pf-v" [class.pf-v-vacio]="!f.emailPersonal">{{ f.emailPersonal || 'Sin registrar' }}</span></div>
            <div class="pf-dato"><span class="pf-k">Correo corporativo</span><span class="pf-v" [class.pf-v-vacio]="!f.emailCorporativo">{{ f.emailCorporativo || 'Sin registrar' }}</span></div>
            @if (!soloErp(d, 'banco')) {
              <div class="pf-dato"><span class="pf-k">Banco</span><span class="pf-v" [class.pf-v-vacio]="!f.banco">{{ f.banco || 'Sin registrar' }}</span></div>
              <div class="pf-dato"><span class="pf-k">Número de cuenta</span><span class="pf-v" [class.pf-v-vacio]="!f.numeroCuenta">{{ f.numeroCuenta || 'Sin registrar' }}</span></div>
            }
            @if (empleado(); as e) {
              <div class="pf-dato"><span class="pf-k">Equipo donde marca</span><span class="pf-v" [class.pf-v-vacio]="!e.dispositivoHabitual">{{ e.dispositivoHabitual ? bonito(e.dispositivoHabitual.alias || e.dispositivoHabitual.sn) : 'Sin equipo habitual' }}</span></div>
            }
          </div>
          <p class="pf-nota" style="margin: 14px 0 0">
            Se cambian en la pestaña <a class="pf-lnk" [routerLink]="['../ficha']">Ficha</a>@if (d.erp) {; lo que manda el ERP ({{ d.erp.empleado }}) se cambia allá}.
          </p>
        } @else {
          <p class="pf-nota" style="margin: 0">{{ cargando() ? 'Cargando…' : 'No se pudo cargar la ficha.' }}</p>
        }
      </section>

      <div class="rs-columna">
        <section class="pf-card pf-seccion">
          <header class="pf-seccion-cab"><h2 class="pf-h2">Para completar el expediente</h2></header>
          @if (ficha()) {
            @if (pendientes().length) {
              <ul class="rs-lista">
                @for (p of pendientes(); track p.texto) {
                  <li>
                    <i class="rs-punto"></i>
                    <span>{{ p.texto }}</span>
                    @if (p.pestana) {
                      <a class="pf-lnk" [routerLink]="['../' + p.pestana]">Completar</a>
                    }
                  </li>
                }
              </ul>
            } @else {
              <p class="pf-nota" style="margin: 0"><i class="pi pi-check-circle" style="color: var(--gx-verde)"></i> El expediente está completo.</p>
            }
          } @else {
            <p class="pf-nota" style="margin: 0">…</p>
          }
        </section>

        <section class="pf-card pf-seccion">
          <header class="pf-seccion-cab">
            <h2 class="pf-h2">Observaciones</h2>
            @if (gestiona && empleado()) {
              <button type="button" class="pf-btn pf-btn-primario" [disabled]="guardando() || observaciones() === (empleado()?.observaciones ?? '')" (click)="guardarObservaciones()">
                <i class="pi" [class.pi-check]="!guardando()" [class.pi-spinner]="guardando()" [class.pi-spin]="guardando()"></i> Guardar
              </button>
            }
          </header>
          @if (gestiona) {
            <textarea pTextarea rows="4" class="w-full" placeholder="Notas internas de RR.HH. sobre el trabajador" [ngModel]="observaciones()" (ngModelChange)="observaciones.set($event)"></textarea>
            <p class="pf-nota" style="margin: 8px 0 0">Las mismas observaciones del equipo biométrico: se ven en el directorio y en la pestaña Equipo.</p>
          } @else {
            <p class="pf-nota" style="margin: 0">{{ empleado()?.observaciones || 'Sin observaciones.' }}</p>
          }
        </section>
      </div>
    </div>
  `,
})
export class ResumenPersona implements OnInit {
  private readonly api = inject(ApiService);
  private readonly toast = inject(MessageService);
  /** El :id de la ruta padre (/empleados/:id/resumen). */
  readonly empleadoId = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));
  readonly gestiona = inject(AuthService).tiene('empleados.gestionar');

  readonly ficha = signal<FichaPersona | null>(null);
  readonly empleado = signal<EmpleadoDto | null>(null);
  readonly requisitos = signal<Requisitos | null>(null);
  readonly asignaciones = signal<AsignacionDto[] | null>(null);
  readonly cargando = signal(true);
  readonly observaciones = signal('');
  readonly guardando = signal(false);

  readonly bonito = bonito;
  readonly fechaLarga = fechaLarga;

  /** Lo que falta, con la pestaña donde se completa. */
  readonly pendientes = computed<Pendiente[]>(() => {
    const d = this.ficha();
    if (!d) return [];
    const f = d.ficha ?? {};
    const lista: Pendiente[] = [];
    // Con el ERP conectado, lo que manda el ERP (ADR-047) o vive solo allá (ADR-055) no se pide aquí
    const enErp: string[] = [];
    const falta = (campo: keyof typeof f, nombre: string, vacio = !f[campo]): string | null => {
      if (!vacio) return null;
      if (this.delErp(d, campo)) {
        enErp.push(nombre);
        return null;
      }
      return nombre;
    };
    if (!f.fotoUrl) lista.push({ texto: 'Foto del trabajador (arriba, "Subir foto")', pestana: null });
    const personales = [falta('ci', 'CI'), falta('fechaNacimiento', 'fecha de nacimiento'), falta('genero', 'género'), falta('estadoCivil', 'estado civil')].filter(Boolean);
    if (personales.length) lista.push({ texto: `Datos personales: falta ${personales.join(', ')}`, pestana: 'ficha' });
    const contacto = [falta('telefono', 'teléfono'), falta('direccion', 'dirección'), falta('emailPersonal', 'correo', !f.emailPersonal && !f.emailCorporativo)].filter(Boolean);
    if (contacto.length) lista.push({ texto: `Contacto: falta ${contacto.join(', ')}`, pestana: 'ficha' });
    if (!(f.contactos ?? []).length) lista.push({ texto: 'Contacto de emergencia', pestana: 'ficha' });
    const laborales = [falta('cargo', 'cargo'), falta('fechaIngreso', 'fecha de ingreso'), falta('tipoContrato', 'tipo de contrato')].filter(Boolean);
    if (laborales.length) lista.push({ texto: `Datos laborales: falta ${laborales.join(', ')}`, pestana: 'ficha' });
    if (falta('banco', 'banco', !f.banco || !f.numeroCuenta)) lista.push({ texto: 'Datos bancarios', pestana: 'ficha' });
    if (enErp.length) lista.push({ texto: `En el ERP (${d.erp?.empleado ?? 'ERP'}) falta: ${enErp.join(', ')}`, pestana: null });
    const r = this.requisitos();
    if (r?.pendientes) lista.push({ texto: `${r.pendientes} ${r.pendientes === 1 ? 'requisito documental pendiente' : 'requisitos documentales pendientes'}`, pestana: 'ficha' });
    const a = this.asignaciones();
    if (a && !a.length) lista.push({ texto: 'Sin horario propio: usa el heredado del equipo o la sucursal', pestana: 'horario' });
    return lista;
  });

  async ngOnInit(): Promise<void> {
    const id = this.empleadoId;
    const [ficha, empleado] = await Promise.all([
      this.api.get<FichaPersona>(`/empleados/${id}/ficha`).catch(() => null),
      this.api.get<EmpleadoDto>(`/empleados/${id}`).catch(() => null),
    ]);
    this.ficha.set(ficha);
    this.empleado.set(empleado);
    this.observaciones.set(empleado?.observaciones ?? '');
    this.cargando.set(false);
    void this.api.get<Requisitos>(`/empleados/${id}/requisitos`).then((r) => this.requisitos.set(r)).catch(() => undefined);
    void this.api.get<AsignacionDto[]>(`/horarios/empleado/${id}`).then((a) => this.asignaciones.set(a)).catch(() => undefined);
  }

  /** Con el ERP conectado hay datos que viven solo allá (ADR-055). */
  soloErp(d: FichaPersona, campo: string): boolean {
    return d.erp?.camposSoloErp?.includes(campo) ?? false;
  }

  /** Lo que manda el ERP (ADR-047) o vive solo allá: no se completa en la app. */
  delErp(d: FichaPersona, campo: string): boolean {
    return this.soloErp(d, campo) || (d.erp?.camposBloqueados?.includes(campo) ?? false);
  }

  edad(iso: string): string {
    const n = new Date(`${iso.slice(0, 10)}T12:00:00`);
    const hoy = new Date();
    let anios = hoy.getFullYear() - n.getFullYear();
    if (hoy.getMonth() < n.getMonth() || (hoy.getMonth() === n.getMonth() && hoy.getDate() < n.getDate())) anios--;
    return `${anios} años`;
  }

  /** "4 años, 9 meses, 7 días". */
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

  async guardarObservaciones(): Promise<void> {
    const e = this.empleado();
    if (!e || this.guardando()) return;
    this.guardando.set(true);
    try {
      await this.api.patch(`/empleados/${e.id}`, { observaciones: this.observaciones().trim() || null });
      this.empleado.set({ ...e, observaciones: this.observaciones().trim() || null });
      this.toast.add({ severity: 'success', summary: 'Observaciones guardadas' });
    } catch (err) {
      const msg = err instanceof HttpErrorResponse && typeof err.error?.message === 'string' ? err.error.message : 'No se pudo guardar';
      this.toast.add({ severity: 'error', summary: 'Error', detail: msg });
    } finally {
      this.guardando.set(false);
    }
  }
}
