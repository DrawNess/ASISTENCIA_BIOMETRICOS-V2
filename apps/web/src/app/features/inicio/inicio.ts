import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { CelebracionesInicio } from './celebraciones-inicio';
import { EstadoEquipo } from './estado-equipo';
import { isoDe, type PermisoInicio } from './inicio-util';
import { MiDia } from './mi-dia';
import { MiLugar, type MiLugarDto } from './mi-lugar';
import { MiMes } from './mi-mes';
import { MisSolicitudes } from './mis-solicitudes';
import { MisTareas } from './mis-tareas';
import { MisVacaciones } from './mis-vacaciones';
import { PendienteDeMi } from './pendiente-de-mi';
import { ProximosEventos, type EventoProximo } from './proximos-eventos';
import { RecursosInicio } from './recursos-inicio';
import { TablonSeccion } from './tablon-seccion';

interface ResumenAgendaDto {
  hoy: string;
  tareasHoy: number;
  tareasVencidas: number;
  pendientesTotal: number;
  proximosEventos: EventoProximo[];
}

/**
 * Inicio tipo portal (2026-10-16, partido en piezas): arriba Mi dia y debajo
 * tres columnas 1 : 2 : 1.13 que terminan a la misma altura. Cada pieza trae
 * lo suyo y aparece cuando llega, sin esperar a la mas lenta; aca solo se pide
 * lo que comparten: que dia es hoy en la zona de la empresa (/agenda/resumen,
 * con los proximos eventos), mis permisos (Mis vacaciones y Mis solicitudes) y
 * mi lugar en el organigrama (Mi lugar y quien aprueba mis solicitudes). El
 * analisis pesado vive en /dashboard; aca va lo accionable del dia. Los
 * estilos (inicio-v2.css) cuelgan de .inicio-v2 y se cargan desde styles.css.
 */
@Component({
  selector: 'app-inicio',
  imports: [
    CelebracionesInicio,
    EstadoEquipo,
    MiDia,
    MiLugar,
    MiMes,
    MisSolicitudes,
    MisTareas,
    MisVacaciones,
    PendienteDeMi,
    ProximosEventos,
    RecursosInicio,
    TablonSeccion,
  ],
  templateUrl: './inicio.html',
})
export class Inicio implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  /** Hoy en la zona de la empresa; si el resumen falla, el dia del navegador. */
  readonly hoy = signal<string | null>(null);
  readonly eventos = signal<EventoProximo[]>([]);
  readonly permisos = signal<PermisoInicio[]>([]);
  readonly miLugar = signal<MiLugarDto | null>(null);
  readonly esGestion = computed(() => this.auth.tiene('reportes.ver'));
  /** Mis vacaciones: se quita por rol o por persona en Configuración → Permisos (ADR-110). */
  readonly verVacaciones = computed(() => this.auth.tiene('vacaciones.ver'));

  ngOnInit(): void {
    void this.api
      .get<PermisoInicio[]>('/permisos/mios')
      .then((p) => this.permisos.set(p))
      .catch(() => undefined);
    void this.api
      .get<{
        vinculado?: boolean;
        ficha: { cargo: string | null } | null;
        area: { nombre: string; color: string | null } | null;
        sucursal: { codigo: string } | null;
        jefeDirecto: { nombres: string; via: string; fotoUrl?: string | null } | null;
        aprueba: { nombres: string; via: string } | null;
      }>('/mi-ficha')
      .then((f) =>
        this.miLugar.set(
          f.vinculado !== false
            ? {
                cargo: f.ficha?.cargo ?? null,
                area: f.area,
                sucursal: f.sucursal?.codigo ?? null,
                jefeDirecto: f.jefeDirecto,
                aprueba: f.aprueba,
              }
            : null,
        ),
      )
      .catch(() => undefined);
    void this.api
      .get<ResumenAgendaDto>('/agenda/resumen')
      .then((r) => {
        this.eventos.set(r.proximosEventos);
        this.hoy.set(r.hoy);
      })
      .catch(() => this.hoy.set(isoDe(new Date())));
  }
}
