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

/** Dashboard completo: todo el analisis detallado (menu Dashboard). */
@Component({
  selector: 'app-dashboard',
  imports: [
    DatePipe,
    RouterLink,
    FormsModule,
    TableModule,
    TagModule,
    ChartModule,
    SelectModule,
    RankingPuntualidad,
  ],
  templateUrl: './dashboard.html',
})
export class Dashboard extends DashboardBase {}
