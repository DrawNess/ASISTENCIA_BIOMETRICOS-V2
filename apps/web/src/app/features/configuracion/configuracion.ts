import { ConfiguracionTabs } from './configuracion-tabs.service';
import { Component, computed, effect, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { TabsModule } from 'primeng/tabs';
import { EmpresaConfig } from './empresa-config';
import { UsuariosConfig } from './usuarios-config';
import { PermisosConfig } from './permisos-config';
import { DocumentosConfig } from './documentos-config';
import { SucursalesConfig } from './sucursales-config';
import { AreasConfig } from './areas-config';
import { CargosConfig } from './cargos-config';
import { FlujoPermisos } from './flujo-permisos';
import { FeriadosConfig } from './feriados-config';
import { ToleranciasConfig } from './tolerancias-config';
import { HorasExtraConfig } from './horas-extra-config';
import { TurnosHorarios } from './turnos-horarios';
import { AuditoriaConfig } from './auditoria-config';
import { IntegracionesConfig } from './integraciones-config';
import { UsoConfig } from './uso-config';
import { FinanzasConfig } from './finanzas-config';
import { Equipos } from '../equipos/equipos';
import { AjustesErpVista } from './ajustes-erp-vista';
import { AjustesErpService } from '../../core/ajustes-erp.service';

@Component({
  selector: 'app-configuracion',
  imports: [
    TabsModule,
    EmpresaConfig,
    UsuariosConfig,
    PermisosConfig,
    DocumentosConfig,
    SucursalesConfig,
    AreasConfig,
    CargosConfig,
    FlujoPermisos,
    FeriadosConfig,
    ToleranciasConfig,
    HorasExtraConfig,
    TurnosHorarios,
    AuditoriaConfig,
    IntegracionesConfig,
    UsoConfig,
    FinanzasConfig,
    Equipos,
    AjustesErpVista,
  ],
  template: `
    <div class="mb-6">
      <h1>Configuración</h1>
      <p class="text-gx-muted text-sm">
        Empresa, usuarios, sucursales, equipos biométricos, turnos y horarios, organigrama (áreas, cargos y gente), feriados y tolerancias.
      </p>
    </div>

    <p-tabs [value]="tabs.activa()" (valueChange)="tabs.ir($event)">
      <p-tablist>
        <p-tab value="empresa">Empresa</p-tab>
        <p-tab value="usuarios">Usuarios</p-tab>
        <p-tab value="permisos">Permisos</p-tab>
        <p-tab value="documentos">Documentos</p-tab>
        <p-tab value="sucursales">Sucursales</p-tab>
        @if (verEquipos()) {
          <p-tab value="biometricos">Biométricos</p-tab>
        }
        <p-tab value="turnos">Turnos y horarios</p-tab>
        <p-tab value="areas">1 · Áreas</p-tab>
        <p-tab value="cargos">2 · Cargos</p-tab>
        <p-tab value="flujo">3 · Organigrama</p-tab>
        <p-tab value="feriados">Feriados</p-tab>
        <p-tab value="tolerancias">Tolerancias</p-tab>
        <p-tab value="horas-extra">Horas extra</p-tab>
        @if (verFinanzas()) {
          <p-tab value="finanzas">Préstamos y anticipos</p-tab>
        }
        <p-tab value="auditoria">Auditoría</p-tab>
        @if (verIntegraciones()) {
          <p-tab value="integraciones">Integraciones</p-tab>
        }
        @if (verUso()) {
          <p-tab value="uso">Uso</p-tab>
        }
      </p-tablist>
      <p-tabpanels>
        <p-tabpanel value="empresa"><app-empresa-config /></p-tabpanel>
        <p-tabpanel value="usuarios"><app-usuarios-config /></p-tabpanel>
        <p-tabpanel value="permisos"><app-permisos-config /></p-tabpanel>
        <p-tabpanel value="documentos"><app-documentos-config /></p-tabpanel>
        <p-tabpanel value="sucursales"><app-sucursales-config /></p-tabpanel>
        @if (verEquipos()) {
          <p-tabpanel value="biometricos"><app-equipos /></p-tabpanel>
        }
        <p-tabpanel value="turnos">
          @if (ajustesErp.activo()) {
            <app-ajustes-erp-vista seccion="horarios" />
            <details class="mt-4">
              <summary class="text-gx-muted cursor-pointer text-sm">Los turnos y horarios que tenía la app (valen para las fechas anteriores)</summary>
              <div class="mt-3 opacity-70" inert><app-turnos-horarios /></div>
            </details>
          } @else {
            <app-turnos-horarios />
          }
        </p-tabpanel>
        <p-tabpanel value="areas"><app-areas-config /></p-tabpanel>
        <p-tabpanel value="cargos"><app-cargos-config /></p-tabpanel>
        <p-tabpanel value="flujo"><app-flujo-permisos /></p-tabpanel>
        <p-tabpanel value="feriados">
          @if (ajustesErp.activo()) {
            <app-ajustes-erp-vista seccion="feriados" />
          } @else {
            <app-feriados-config />
          }
        </p-tabpanel>
        <p-tabpanel value="tolerancias">
          @if (ajustesErp.activo()) {
            <app-ajustes-erp-vista seccion="tolerancias" />
          } @else {
            <app-tolerancias-config />
          }
        </p-tabpanel>
        <p-tabpanel value="horas-extra"><app-horas-extra-config /></p-tabpanel>
        @if (verFinanzas()) {
          <p-tabpanel value="finanzas"><app-finanzas-config /></p-tabpanel>
        }
        <p-tabpanel value="auditoria"><app-auditoria-config /></p-tabpanel>
        @if (verIntegraciones()) {
          <p-tabpanel value="integraciones"><app-integraciones-config /></p-tabpanel>
        }
        @if (verUso()) {
          <p-tabpanel value="uso"><app-uso-config /></p-tabpanel>
        }
      </p-tabpanels>
    </p-tabs>
  `,
})
export class Configuracion {
  protected readonly tabs = inject(ConfiguracionTabs);
  /** Con los ajustes de asistencia en el ERP (ADR-116), esas pestañas se ven de solo lectura. */
  protected readonly ajustesErp = inject(AjustesErpService);
  private readonly auth = inject(AuthService);
  /** Conectar con el ERP es solo para quien gestiona las integraciones (ADR-047). */
  protected readonly verIntegraciones = computed(() => this.auth.tiene('integraciones.gestionar'));
  /** El uso de la app y la web lo mira solo el admin (ADR-072). */
  protected readonly verUso = computed(() => this.auth.tiene('uso.ver'));
  /** Los equipos biométricos (antes en el riel, 2026-10-20): quien los gestiona. */
  protected readonly verEquipos = computed(() => this.auth.tiene('equipos.gestionar'));
  /** Las reglas de anticipos y prestamos (ADR-074): nadie las ve hasta que el admin da el permiso. */
  protected readonly verFinanzas = computed(() => this.auth.tiene('finanzas.reglas'));

  constructor() {
    // La pestaña vive en la URL (?tab=feriados, 2026-10-19): al actualizar sigue en la misma,
    // el botón de volver del navegador recorre las que visitó y los avisos (el del control del
    // ERP, por ejemplo) pueden abrir una directo. Los pasos del organigrama cambian la señal y
    // el efecto la lleva a la URL.
    const ruta = inject(ActivatedRoute);
    const router = inject(Router);
    void this.ajustesErp.cargar(true);
    ruta.queryParamMap.pipe(takeUntilDestroyed()).subscribe((q) => this.tabs.ir(q.get('tab') ?? undefined));
    effect(() => {
      const tab = this.tabs.activa();
      const enUrl = ruta.snapshot.queryParamMap.get('tab') ?? 'empresa';
      if (tab === enUrl) return;
      void router.navigate([], {
        relativeTo: ruta,
        // `ver` es el apartado de Integraciones: no acompaña a otra pestaña.
        queryParams: { tab: tab === 'empresa' ? null : tab, ver: null },
        queryParamsHandling: 'merge',
      });
    });
  }
}
