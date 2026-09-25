import { ConfiguracionTabs } from './configuracion-tabs.service';
import { Component, inject } from '@angular/core';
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
import { TurnosHorarios } from './turnos-horarios';
import { AuditoriaConfig } from './auditoria-config';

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
    TurnosHorarios,
    AuditoriaConfig,
  ],
  template: `
    <div class="mb-6">
      <h1>Configuracion</h1>
      <p class="text-gx-muted text-sm">
        Empresa, usuarios, sucursales, turnos y horarios, organigrama (areas, cargos y gente), feriados y tolerancias.
      </p>
    </div>

    <p-tabs [value]="tabs.activa()" (valueChange)="tabs.ir($event)">
      <p-tablist>
        <p-tab value="empresa">Empresa</p-tab>
        <p-tab value="usuarios">Usuarios</p-tab>
        <p-tab value="permisos">Permisos</p-tab>
        <p-tab value="documentos">Documentos</p-tab>
        <p-tab value="sucursales">Sucursales</p-tab>
        <p-tab value="turnos">Turnos y horarios</p-tab>
        <p-tab value="areas">1 · Areas</p-tab>
        <p-tab value="cargos">2 · Cargos</p-tab>
        <p-tab value="flujo">3 · Organigrama</p-tab>
        <p-tab value="feriados">Feriados</p-tab>
        <p-tab value="tolerancias">Tolerancias</p-tab>
        <p-tab value="auditoria">Auditoria</p-tab>
      </p-tablist>
      <p-tabpanels>
        <p-tabpanel value="empresa"><app-empresa-config /></p-tabpanel>
        <p-tabpanel value="usuarios"><app-usuarios-config /></p-tabpanel>
        <p-tabpanel value="permisos"><app-permisos-config /></p-tabpanel>
        <p-tabpanel value="documentos"><app-documentos-config /></p-tabpanel>
        <p-tabpanel value="sucursales"><app-sucursales-config /></p-tabpanel>
        <p-tabpanel value="turnos"><app-turnos-horarios /></p-tabpanel>
        <p-tabpanel value="areas"><app-areas-config /></p-tabpanel>
        <p-tabpanel value="cargos"><app-cargos-config /></p-tabpanel>
        <p-tabpanel value="flujo"><app-flujo-permisos /></p-tabpanel>
        <p-tabpanel value="feriados"><app-feriados-config /></p-tabpanel>
        <p-tabpanel value="tolerancias"><app-tolerancias-config /></p-tabpanel>
        <p-tabpanel value="auditoria"><app-auditoria-config /></p-tabpanel>
      </p-tabpanels>
    </p-tabs>
  `,
})
export class Configuracion {
  protected readonly tabs = inject(ConfiguracionTabs);
}
