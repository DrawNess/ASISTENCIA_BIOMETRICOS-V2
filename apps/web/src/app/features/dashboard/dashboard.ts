import { Component, inject, signal } from '@angular/core';
import { MessageService } from 'primeng/api';
import { TableModule } from 'primeng/table';
import { DialogModule } from 'primeng/dialog';
import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { TagModule } from 'primeng/tag';
import { AuthService } from '../../core/auth.service';

interface KpiTile {
  label: string;
  valor: number;
  /** clases de acento de la paleta chart (docs/05 § 1) */
  accentBg: string;
  accentText: string;
}

interface FilaDemo {
  pin: string;
  nombre: string;
  sucursal: string;
  entrada: string;
  retrasoMin: number;
}

/**
 * Dashboard F0: datos de ejemplo ESTATICOS.
 * Su unico proposito es validar el tema Gemmatex sobre PrimeNG temprano
 * (riesgo #4 del plan). El dashboard real por rol llega en F1/F2.
 */
@Component({
  selector: 'app-dashboard',
  imports: [TableModule, DialogModule, ButtonModule, InputTextModule, TagModule],
  templateUrl: './dashboard.html',
})
export class Dashboard {
  protected readonly auth = inject(AuthService);
  private readonly toast = inject(MessageService);

  protected readonly modalAbierto = signal(false);

  protected readonly tiles: KpiTile[] = [
    { label: 'Presentes', valor: 42, accentBg: 'bg-chart-3-soft', accentText: 'text-chart-3' },
    { label: 'Sin marcar', valor: 5, accentBg: 'bg-chart-4-soft', accentText: 'text-gx-warn' },
    { label: 'Con permiso', valor: 2, accentBg: 'bg-chart-2-soft', accentText: 'text-chart-2' },
    { label: 'Ausentes', valor: 3, accentBg: 'bg-chart-8-soft', accentText: 'text-chart-8' },
    { label: 'Retrasos hoy', valor: 4, accentBg: 'bg-chart-5-soft', accentText: 'text-chart-5' },
  ];

  protected readonly filas: FilaDemo[] = [
    { pin: '7', nombre: 'Maria Quispe', sucursal: 'Oficina', entrada: '08:38', retrasoMin: 0 },
    { pin: '12', nombre: 'Carlos Mamani', sucursal: 'Oficina', entrada: '08:52', retrasoMin: 7 },
    { pin: '5', nombre: 'Ana Flores', sucursal: 'Llojeta', entrada: '08:41', retrasoMin: 0 },
    { pin: '19', nombre: 'Jorge Condori', sucursal: 'Oficina', entrada: '09:15', retrasoMin: 30 },
    { pin: '3', nombre: 'Lucia Choque', sucursal: 'Llojeta', entrada: '08:45', retrasoMin: 0 },
  ];

  protected guardarDemo(): void {
    this.modalAbierto.set(false);
    this.toast.add({
      severity: 'success',
      summary: 'Guardado',
      detail: 'El modal y el toast usan el tema Gemmatex',
    });
  }
}
