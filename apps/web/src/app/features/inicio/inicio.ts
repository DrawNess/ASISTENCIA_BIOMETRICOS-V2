import { Component } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { TagModule } from 'primeng/tag';
import { ChartModule } from 'primeng/chart';
import { SelectModule } from 'primeng/select';
import { DashboardBase } from '../dashboard/dashboard-base';
import { RankingPuntualidad } from '../dashboard/ranking-puntualidad';

/** Inicio: vista liviana (lo esencial del dia + ranking de puntualidad). */
@Component({
  selector: 'app-inicio',
  imports: [
    DatePipe,
    FormsModule,
    TableModule,
    TagModule,
    ChartModule,
    SelectModule,
    RankingPuntualidad,
  ],
  templateUrl: './inicio.html',
  // Borde marcado en las tarjetas de esta vista (pedido para Inicio).
  styles: `
    :host .gx-card {
      border-color: #000;
      border-width: 3px;
    }
  `,
})
export class Inicio extends DashboardBase {}
