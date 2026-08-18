import { Component, computed, input } from '@angular/core';
import type { MetricasDto } from './dashboard-base';

const PALETA = ['#004ab1', '#29a8e0', '#21b0a0', '#f5c33b', '#f28c38', '#6abf69', '#8b7fd4', '#e05d5d'];

/** Leaderboard de puntualidad (mas retraso / mas puntuales) con barras + avatares. */
@Component({
  selector: 'app-ranking-puntualidad',
  templateUrl: './ranking-puntualidad.html',
})
export class RankingPuntualidad {
  readonly ranking = input<MetricasDto['ranking'] | null>(null);

  readonly maxRetraso = computed(() =>
    Math.max(1, ...(this.ranking()?.masRetraso ?? []).map((r) => r.minutos)),
  );
  readonly maxPuntual = computed(() =>
    Math.max(1, ...(this.ranking()?.masPuntuales ?? []).map((r) => r.diasPuntual)),
  );

  /** Ancho de la barra en % (minimo 6% para que siempre se vea). */
  pct(valor: number, max: number): number {
    return Math.max(6, Math.round((valor / max) * 100));
  }

  iniciales(nombre: string): string {
    return nombre
      .split(/[\s.,_]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('');
  }

  /** Color estable por nombre (variedad tipo leaderboard). */
  color(nombre: string): string {
    let h = 0;
    for (const c of nombre) h = h * 31 + c.charCodeAt(0);
    return PALETA[Math.abs(h) % PALETA.length]!;
  }
}
