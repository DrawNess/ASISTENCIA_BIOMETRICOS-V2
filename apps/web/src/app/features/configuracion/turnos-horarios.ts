import { Component } from '@angular/core';
import { TabsModule } from 'primeng/tabs';
import { TurnosConfig } from './turnos-config';
import { HorariosConfig } from './horarios-config';
import { PatronesConfig } from './patrones-config';

@Component({
  selector: 'app-turnos-horarios',
  imports: [TabsModule, TurnosConfig, HorariosConfig, PatronesConfig],
  template: `
    <p-tabs value="turnos">
      <p-tablist>
        <p-tab value="turnos">Turnos</p-tab>
        <p-tab value="semanales">Horarios semanales</p-tab>
        <p-tab value="patrones">Patrones rotativos</p-tab>
      </p-tablist>
      <p-tabpanels>
        <p-tabpanel value="turnos"><app-turnos-config /></p-tabpanel>
        <p-tabpanel value="semanales"><app-horarios-config /></p-tabpanel>
        <p-tabpanel value="patrones"><app-patrones-config /></p-tabpanel>
      </p-tabpanels>
    </p-tabs>
  `,
})
export class TurnosHorarios {}
