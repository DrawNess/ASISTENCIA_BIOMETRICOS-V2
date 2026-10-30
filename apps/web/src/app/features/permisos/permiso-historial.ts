import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { TableModule } from 'primeng/table';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { InputTextModule } from 'primeng/inputtext';
import { TagModule } from 'primeng/tag';
import { textoDuracion } from '@asistencia/shared';
import { ApiService } from '../../core/api.service';
import { PermisoCamino } from './permiso-camino';
import {
  ESTADO_LABEL,
  etiquetaEstado as etiquetaDeEstado,
  TIPOS_PERMISO,
  TIPO_LABEL,
  severidadEstado,
  type EstadoPermiso,
  type PermisoDto,
} from './permiso-modelo';
import { duracionPermiso } from './permiso-vista';

export interface PermisoHistorialDto extends PermisoDto {
  mensajes: number;
  /** Horas que tardo cada escalon; null si no llego a ese punto. */
  horasHastaJefe: number | null;
  horasHastaRrhh: number | null;
  horasTotal: number | null;
}

interface AreaDto {
  id: number;
  nombre: string;
}

/**
 * Que fecha mira el periodo. Por defecto la solicitud: un permiso pedido hoy
 * para octubre tiene que aparecer en "este mes", que es lo que se audita.
 */
const EJES = [
  { label: 'Fecha de solicitud', value: 'solicitud' },
  { label: 'Fecha de aprobacion', value: 'aprobacion' },
  { label: 'Dias del permiso', value: 'permiso' },
];

const ESTADOS = (Object.keys(ESTADO_LABEL) as EstadoPermiso[]).map((v) => ({
  label: ESTADO_LABEL[v],
  value: v,
}));

/**
 * Historial de permisos: lo que ya paso, con la hora de cada aprobacion y el
 * criterio con que se resolvio. Antes un permiso aprobado desaparecia de la
 * bandeja y no quedaba a la vista en ningun lado.
 *
 * El alcance lo decide el backend segun el rol; aca solo se filtra.
 */
@Component({
  selector: 'app-permiso-historial',
  imports: [
    DatePipe,
    RouterLink,
    FormsModule,
    TableModule,
    ButtonModule,
    SelectModule,
    DatePickerModule,
    InputTextModule,
    TagModule,
    PermisoCamino,
  ],
  templateUrl: './permiso-historial.html',
})
export class PermisoHistorial implements OnInit {
  private readonly api = inject(ApiService);

  readonly permisos = signal<PermisoHistorialDto[]>([]);
  readonly areas = signal<AreaDto[]>([]);
  readonly cargando = signal(true);

  readonly estados = ESTADOS;
  readonly ejes = EJES;
  readonly tipos = TIPOS_PERMISO;
  readonly severidad = severidadEstado;

  // Por defecto, el mes en curso: el caso comun es "que paso este mes".
  readonly eje = signal('solicitud');
  readonly rango = signal<Date[] | null>(inicioDeMes());
  readonly estado = signal<EstadoPermiso | null>(null);
  readonly tipo = signal<string | null>(null);
  readonly areaId = signal<number | null>(null);
  readonly texto = signal('');

  readonly resumen = computed(() => {
    const p = this.permisos();
    return {
      total: p.length,
      aprobados: p.filter((x) => x.estado === 'aprobado').length,
      rechazados: p.filter((x) => x.estado === 'rechazado').length,
      enTramite: p.filter((x) => x.estado === 'solicitado' || x.estado === 'aprobado_jefe').length,
    };
  });

  async ngOnInit(): Promise<void> {
    // Las areas son para el filtro; si el rol no las puede ver, no pasa nada.
    this.api
      .get<AreaDto[]>('/areas')
      .then((a) => this.areas.set(a))
      .catch(() => this.areas.set([]));
    await this.buscar();
  }

  async buscar(): Promise<void> {
    this.cargando.set(true);
    try {
      const r = this.rango();
      const params: Record<string, string | number> = { eje: this.eje() };
      if (r?.[0]) params['desde'] = iso(r[0]);
      if (r?.[1]) params['hasta'] = iso(r[1]);
      if (this.estado()) params['estado'] = this.estado() as string;
      if (this.tipo()) params['tipo'] = this.tipo() as string;
      if (this.areaId()) params['areaId'] = this.areaId() as number;
      if (this.texto().trim()) params['q'] = this.texto().trim();
      this.permisos.set(await this.api.get<PermisoHistorialDto[]>('/permisos/historial', params));
    } finally {
      this.cargando.set(false);
    }
  }

  limpiar(): void {
    this.eje.set('solicitud');
    this.rango.set(inicioDeMes());
    this.estado.set(null);
    this.tipo.set(null);
    this.areaId.set(null);
    this.texto.set('');
    void this.buscar();
  }

  etiquetaTipo(tipo: string): string {
    return TIPO_LABEL[tipo as keyof typeof TIPO_LABEL] ?? tipo;
  }

  /** Con la parte de RR.HH. de lo aprobado: confirmar, la hoja firmada, registrar (ADR-100). */
  etiquetaEstado(p: Parameters<typeof etiquetaDeEstado>[0]): string {
    return etiquetaDeEstado(p);
  }

  nombre(u: { nombreCompleto: string | null; email: string } | null): string {
    if (!u) return '—';
    return u.nombreCompleto?.trim() || u.email;
  }

  /** "3 h" / "2 d 4 h": cuanto estuvo esperando en cada escalon. */
  demora(horas: number | null): string {
    if (horas === null) return '—';
    if (horas < 1) return `${Math.round(horas * 60)} min`;
    if (horas < 48) return `${Math.round(horas)} h`;
    return `${Math.floor(horas / 24)} d ${Math.round(horas % 24)} h`;
  }

  dias(p: PermisoHistorialDto): number {
    const d = Math.round((Date.parse(p.fechaHasta) - Date.parse(p.fechaDesde)) / 86_400_000) + 1;
    return p.medioDia && d === 1 ? 0.5 : d;
  }

  /** Lo que dura, en la columna de fechas (ADR-096): las horas, la mitad del día o los días. */
  cuanto(p: PermisoHistorialDto): string {
    if (p.horaDesde) return `${textoDuracion(p)} · ${duracionPermiso(p)}`;
    const d = this.dias(p);
    if (p.medioDia && d === 0.5) return textoDuracion(p);
    return `${d} ${d === 1 ? 'día' : 'días'}`;
  }
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function inicioDeMes(): Date[] {
  const hoy = new Date();
  return [new Date(hoy.getFullYear(), hoy.getMonth(), 1), hoy];
}
