import { Component, OnInit, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { ApiService, type SucursalDto } from '../../core/api.service';
import type { BrechaDto } from './vacaciones-modelo';

/**
 * Brecha salarial por genero: salario basico promedio de mujeres y hombres
 * por cargo (o por area) y la diferencia en porcentaje. Sale de la ficha
 * (genero y salario basico), que RRHH carga o importa.
 */
@Component({
  selector: 'app-brecha-salarial',
  imports: [DecimalPipe, FormsModule, ButtonModule, SelectModule],
  templateUrl: './brecha-salarial.html',
})
export class BrechaSalarial implements OnInit {
  private readonly api = inject(ApiService);

  readonly datos = signal<BrechaDto | null>(null);
  readonly cargando = signal(true);
  readonly por = signal<'cargo' | 'area'>('cargo');
  readonly sucursales = signal<SucursalDto[]>([]);
  readonly sucursalId = signal<number | null>(null);

  async ngOnInit(): Promise<void> {
    this.sucursales.set(await this.api.get<SucursalDto[]>('/sucursales'));
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const params: Record<string, string | number> = { por: this.por() };
      if (this.sucursalId()) params['sucursalId'] = this.sucursalId() as number;
      this.datos.set(await this.api.get<BrechaDto>('/vacaciones/brecha', params));
    } finally {
      this.cargando.set(false);
    }
  }

  elegirPor(v: 'cargo' | 'area'): void {
    this.por.set(v);
    void this.cargar();
  }

  elegirSucursal(id: number | null): void {
    this.sucursalId.set(id);
    void this.cargar();
  }

  /** Solo se colorea una brecha que ya es una senal, no el ruido de 1 o 2 puntos. */
  clase(pct: number | null): string {
    if (pct === null) return 'text-gx-muted';
    if (Math.abs(pct) >= 5) return pct > 0 ? 'text-gx-danger font-bold' : 'text-chart-5 font-bold';
    return '';
  }
}
