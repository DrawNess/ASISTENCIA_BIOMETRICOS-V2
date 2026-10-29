import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import type { KpiDia } from '../dashboard/dashboard-base';
import { colorAvatar, iniciales } from './inicio-util';

/** Alguien que trabaja hoy y donde marco la entrada. */
interface PersonaTrabajando {
  nombre: string;
  sucursal: string;
  marcoEn: string | null;
  entrada: string | null;
  fotoUrl: string | null;
}

interface TrabajandoHoy {
  enSuOficina: PersonaTrabajando[];
  enOtraSucursal: PersonaTrabajando[];
  fueraDeOficina: PersonaTrabajando[];
  aMano: PersonaTrabajando[];
}

/**
 * Estado de mi equipo (jefes, RR.HH. y admin), como en Bizneo: quien no
 * marco, quien esta ausente y donde marco la entrada quien trabaja hoy. Solo
 * el dia, con el endpoint liviano /dashboard/hoy.
 */
@Component({
  selector: 'app-estado-equipo',
  imports: [NgTemplateOutlet, RouterLink],
  templateUrl: './estado-equipo.html',
  host: { style: 'display: contents' },
})
export class EstadoEquipo {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  readonly hoy = input<string | null>(null);
  /** "Ver todos": el Dashboard para quien ve toda la empresa; Mi equipo (2026-10-19) para un jefe. */
  readonly rutaEquipo = computed(() => (this.auth.tiene('reportes.ver') ? '/dashboard' : '/mi-equipo'));

  readonly equipoHoy = signal<(KpiDia & { horasExtra: number }) | null>(null);
  readonly equipoListo = signal(false);
  /** Quienes de mi gente todavia no marcaron entrada hoy. */
  readonly sinMarcarHoy = signal<
    Array<{ nombre: string; sucursal: string; fotoUrl?: string | null }>
  >([]);
  readonly ausenciasHoy = signal<
    Array<{ nombre: string; detalle: string; fotoUrl?: string | null }>
  >([]);
  /** Quienes trabajan hoy, segun donde marcaron (su oficina, otra sucursal, fuera, a mano). */
  private readonly trabajandoHoy = signal<TrabajandoHoy | null>(null);
  readonly iniciales = iniciales;
  readonly colorAvatar = colorAvatar;

  constructor() {
    effect(() => {
      const hoy = this.hoy();
      if (!hoy) return;
      void this.cargar(hoy);
    });
  }

  private async cargar(hoy: string): Promise<void> {
    const veAusencias = this.auth.tiene('agenda.equipo') || this.auth.tiene('agenda.todos');
    await Promise.allSettled([
      this.api
        .get<{
          hoy: KpiDia & { horasExtra: number };
          sinMarcarHoy: Array<{ nombre: string; sucursal: string; fotoUrl?: string | null }>;
          trabajandoHoy: TrabajandoHoy;
        }>('/dashboard/hoy', { dia: hoy })
        .then((m) => {
          this.equipoHoy.set(m.hoy);
          this.sinMarcarHoy.set(m.sinMarcarHoy);
          this.trabajandoHoy.set(m.trabajandoHoy);
        })
        .catch(() => this.equipoHoy.set(null))
        .finally(() => this.equipoListo.set(true)),
      veAusencias
        ? this.api
            .get<
              Array<{
                meta: {
                  nombre: string;
                  tipoEtiqueta: string;
                  medioDia: boolean;
                  /** Medio día con su mitad o unas horas (ADR-096). */
                  duracion?: string;
                  fotoUrl?: string | null;
                };
              }>
            >('/agenda/ausencias', { desde: hoy, hasta: hoy })
            .then((ausencias) =>
              this.ausenciasHoy.set(
                ausencias.map((a) => ({
                  nombre: a.meta.nombre,
                  detalle: a.meta.tipoEtiqueta + (a.meta.duracion ? ` (${a.meta.duracion})` : a.meta.medioDia ? ' (medio día)' : ''),
                  fotoUrl: a.meta.fotoUrl ?? null,
                })),
              ),
            )
        : Promise.resolve(),
    ]);
  }

  /** Recuadros de "Trabajando", como en Bizneo. */
  readonly gruposTrabajando = computed(() => {
    const t = this.trabajandoHoy();
    if (!t) return [];
    const aPila = (lista: PersonaTrabajando[], detalle: (p: PersonaTrabajando) => string) =>
      lista.map((p) => ({ nombre: p.nombre, fotoUrl: p.fotoUrl, detalle: detalle(p) }));
    const hora = (p: PersonaTrabajando) => (p.entrada ? ` a las ${p.entrada}` : '');
    const grupos: Array<{
      clave: string;
      titulo: string;
      icono: string;
      personas: ReturnType<typeof aPila>;
      vacio: string;
      /** A dónde lleva el grupo (por defecto, el Dashboard). */
      ruta?: string;
    }> = [
      {
        clave: 'oficina',
        titulo: 'En su oficina',
        icono: 'pi pi-building',
        personas: aPila(t.enSuOficina, (p) => `${p.nombre} · entró${hora(p)} en ${p.sucursal}`),
        vacio: 'Nadie marcó todavía en su sucursal.',
      },
      {
        clave: 'otra',
        titulo: 'En otra sucursal',
        icono: 'pi pi-directions',
        personas: aPila(
          t.enOtraSucursal,
          (p) => `${p.nombre} (${p.sucursal}) · marcó en ${p.marcoEn ?? '?'}${hora(p)}`,
        ),
        vacio: 'Nadie marcó en otra sucursal.',
      },
      // Lleva a las marcas de afuera, con la foto y la ubicación (ADR-066).
      {
        clave: 'fuera',
        titulo: 'Fuera de la oficina',
        icono: 'pi pi-map-marker',
        personas: aPila(
          t.fueraDeOficina,
          (p) => `${p.nombre} · marcó desde la app del celular${hora(p)}`,
        ),
        vacio: 'Nadie marcó hoy desde la app del celular.',
        ruta: '/marcas-fuera',
      },
    ];
    if (t.aMano.length > 0) {
      grupos.push({
        clave: 'mano',
        titulo: 'Registrado a mano',
        icono: 'pi pi-pencil',
        personas: aPila(t.aMano, (p) => `${p.nombre} · marca cargada a mano${hora(p)}`),
        vacio: '',
      });
    }
    return grupos;
  });

  /** Lista de personas para la pila de caras, con el texto que aparece al pasar el mouse. */
  pilaDe(
    lista: Array<{ nombre: string; fotoUrl?: string | null; sucursal?: string; detalle?: string }>,
    tipo: 'sinmarcar' | 'ausencia',
  ): Array<{ nombre: string; fotoUrl: string | null; detalle: string }> {
    return lista.map((p) => ({
      nombre: p.nombre,
      fotoUrl: p.fotoUrl ?? null,
      detalle:
        tipo === 'sinmarcar'
          ? `${p.nombre} · ${p.sucursal ?? ''}`
          : `${p.nombre} · ${p.detalle ?? ''}`,
    }));
  }
}
