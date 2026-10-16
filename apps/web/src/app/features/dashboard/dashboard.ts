import { Component } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ChartModule } from 'primeng/chart';
import { SelectModule } from 'primeng/select';
import { DashboardBase } from './dashboard-base';
import { RankingPuntualidad } from './ranking-puntualidad';
import { MarcaFueraDialog } from '../marcas-fuera/marca-fuera-dialog';
import { Avatar } from '../../core/avatar';

/** Dashboard completo: todo el analisis detallado (menu Dashboard). */
@Component({
  selector: 'app-dashboard',
  imports: [
    Avatar,
    DatePipe,
    RouterLink,
    FormsModule,
    TableModule,
    TagModule,
    ChartModule,
    SelectModule,
    RankingPuntualidad,
    MarcaFueraDialog,
  ],
  templateUrl: './dashboard.html',
  // Mismo borde marcado que en Inicio.
  styles: `
    :host .gx-card {
      border-color: #000;
      border-width: 3px;
    }
  `,
})
export class Dashboard extends DashboardBase {}
