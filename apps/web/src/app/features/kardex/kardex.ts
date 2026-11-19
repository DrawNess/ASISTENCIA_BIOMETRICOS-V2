import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { InputTextModule } from 'primeng/inputtext';
import { textoDuracion } from '@asistencia/shared';
import { ApiService } from '../../core/api.service';
import { SueldoErpComponent } from '../perfil/sueldo-erp';
import { RequisitosComponent, type Requisitos } from './requisitos';
import { FiniquitoComponent } from '../perfil/finiquito';

interface Resumen {
  diasLaborables: number;
  diasConMarca: number;
  faltas: number;
  permisosDias: number;
  /** Horas de permisos por horas (ADR-096). */
  permisosHoras?: number;
  horasTrabajadas: number;
  retrasoCantidad: number;
  retrasoMinutos: number;
  salidaTempranoCantidad: number;
  salidaTempranoMinutos: number;
  horasFaltantes: number;
  extrasLaborables: number;
  extrasFestivos: number;
  diasRevisar: number;
}

interface Indicadores {
  asistencia: number | null;
  puntualidad: number | null;
}

interface Gestion {
  numero: number;
  desde: string;
  hasta: string;
  ganados: number;
  tomados: number;
  usados: number;
  quedan: number;
  cerrada: boolean;
}

interface KardexDto {
  empleado: {
    id: number;
    pin: string;
    nombre: string;
    activo: boolean;
    observaciones: string | null;
    sucursal: { codigo: string; nombre: string };
    area: { nombre: string; color: string | null } | null;
    usuario: { email: string; rol: string } | null;
  };
  /** Solo lo que la app guarda (ADR-055): el carnet, el contrato y los datos personales estan en el ERP. */
  ficha: {
    nombreCompleto: string | null;
    fechaNacimiento: string | null;
    telefono: string | null;
    emailCorporativo: string | null;
    cargo: string | null;
    fechaIngreso: string | null;
    fotoUrl: string | null;
  } | null;
  antiguedad: { texto: string } | null;
  jefeDirecto: { nombres: string; via: string } | null;
  aprueba: { nombres: string; via: string } | null;
  erp: { empleado: string; nombre: string | null } | null;
  /** El sueldo lo ve solo el admin: con el ERP se lee al momento; sin el, viene en sueldoApp. */
  puedeVerSueldo: boolean;
  sueldoApp: number | null;
  requisitos: Requisitos | null;
  periodo: { desde: string; hasta: string; hoy: string };
  asistencia: {
    resumen: Resumen | null;
    indicadores: Indicadores | null;
    meses: Array<{ mes: string; resumen: Resumen | null; indicadores: Indicadores | null }>;
  };
  vacaciones: {
    resumen: {
      saldo: number;
      saldoConDuodecimas: number;
      proporcionalEnCurso: number;
      ganados: number;
      tomados: number;
      gestiones: Gestion[];
      alertas: string[];
      gestionesSinTomar: number;
    };
    consumos: Array<{ id: number; tipo: string; desde: string; hasta: string; dias: number; motivo: string }>;
  };
  permisos: Array<{
    id: number;
    tipo: string;
    fechaDesde: string;
    fechaHasta: string;
    medioDia: boolean;
    mitad?: string | null;
    horaDesde?: string | null;
    horaHasta?: string | null;
    estado: string;
    motivo: string;
    /** Todavia espera el visto bueno de su sede (ADR-097). */
    esperaVistoBueno?: boolean;
  }>;
  historial: Array<{ id: number; cuando: string; accion: string; texto: string; quien: string; detalle: string | null }>;
}

type Rango = 'ultimos12' | 'este_anio' | 'anio_pasado' | 'personalizado';

// Partial: un tipo que no esté aquí se muestra con su clave (el ?? del template).
const TIPOS: Partial<Record<string, string>> = {
  vacacion: 'Vacación',
  a_cuenta_vacacion: 'A cuenta de vacación',
  permiso_goce: 'Permiso con goce',
  permiso_sin_goce: 'Permiso sin goce',
  licencia_medica: 'Licencia médica',
  compensacion: 'Compensación',
  cumpleanos: 'Medio día de cumpleaños',
  otro: 'Otro',
  permiso: 'Permiso (por calificar)',
};

const ESTADOS: Partial<Record<string, string>> = {
  visto_bueno: 'Esperando el visto bueno',
  solicitado: 'Esperando al jefe',
  aprobado_jefe: 'Aprobado · falta registrar',
  aprobado: 'Aprobado',
  rechazado: 'Rechazado',
  cancelado: 'Cancelado',
};

const ALERTAS: Record<string, string> = {
  sin_fecha_ingreso: 'Sin fecha de ingreso: no se puede calcular el saldo',
  acumulacion: 'Acumula gestiones sin tomar',
  saldo_negativo: 'Saldo negativo (adelanto)',
  primer_anio: 'Todavía no cumplió su primer año',
  fraccionamiento: 'Tomó la vacación en más de 3 partes en una gestión',
  medias_jornadas: 'Pasó el máximo de medias jornadas',
};

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/**
 * Kardex del trabajador (ADR-054): todo lo de una persona en una pagina para
 * tomar decisiones, y para imprimir. Junta lo que la app ya calcula: ficha y
 * organigrama, asistencia del periodo y mes a mes (el motor de los
 * reportes), vacaciones, permisos, documentos del expediente (tiene / no
 * tiene) e historial. El sueldo sale solo para el admin (ADR-055).
 */
@Component({
  selector: 'app-kardex',
  imports: [DatePipe, FormsModule, RouterLink, ButtonModule, SelectModule, InputTextModule, SueldoErpComponent, RequisitosComponent, FiniquitoComponent],
  templateUrl: './kardex.html',
})
export class Kardex implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly empleadoId = Number(this.route.snapshot.paramMap.get('id'));
  readonly k = signal<KardexDto | null>(null);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly rango = signal<Rango>('ultimos12');
  readonly desde = signal('');
  readonly hasta = signal('');

  readonly rangos: Array<{ label: string; value: Rango }> = [
    { label: 'Últimos 12 meses', value: 'ultimos12' },
    { label: 'Este año', value: 'este_anio' },
    { label: 'Año pasado', value: 'anio_pasado' },
    { label: 'Otras fechas', value: 'personalizado' },
  ];
  readonly tipos = TIPOS;

  /** " (medio día por la tarde)", " (de 16:00 a 18:30)" o nada (ADR-096). */
  duracionDe(p: { medioDia: boolean; mitad?: string | null; horaDesde?: string | null; horaHasta?: string | null }): string {
    const t = textoDuracion(p);
    return t ? ` (${t})` : '';
  }
  readonly estados = ESTADOS;

  readonly alertasVacacion = computed(() => (this.k()?.vacaciones.resumen.alertas ?? []).map((a) => ALERTAS[a] ?? a));
  readonly gestiones = computed(() => [...(this.k()?.vacaciones.resumen.gestiones ?? [])].reverse().slice(0, 4));

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    try {
      const params = this.rango() === 'ultimos12' ? undefined : { desde: this.desde(), hasta: this.hasta() };
      const k = await this.api.get<KardexDto>(`/empleados/${this.empleadoId}/kardex`, params);
      this.k.set(k);
      this.desde.set(k.periodo.desde);
      this.hasta.set(k.periodo.hasta);
      this.error.set(null);
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse && typeof e.error?.message === 'string' ? e.error.message : 'No se pudo armar el kardex');
    } finally {
      this.cargando.set(false);
    }
  }

  elegirRango(r: Rango): void {
    this.rango.set(r);
    const hoy = this.k()?.periodo.hoy ?? new Date().toISOString().slice(0, 10);
    const y = Number(hoy.slice(0, 4));
    if (r === 'este_anio') {
      this.desde.set(`${y}-01-01`);
      this.hasta.set(hoy);
    } else if (r === 'anio_pasado') {
      this.desde.set(`${y - 1}-01-01`);
      this.hasta.set(`${y - 1}-12-31`);
    }
    if (r !== 'personalizado') void this.cargar();
  }

  imprimir(): void {
    window.print();
  }

  volver(): void {
    void this.router.navigate(['/empleados']);
  }

  mes(m: string): string {
    return `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
  }

  pct(n: number | null | undefined): string {
    return n === null || n === undefined ? '—' : `${n.toLocaleString('es-BO', { maximumFractionDigits: 1 })} %`;
  }

  num(n: number | null | undefined, decimales = 0): string {
    return n === null || n === undefined ? '—' : n.toLocaleString('es-BO', { maximumFractionDigits: decimales });
  }

  bs(n: number | null | undefined): string {
    return n === null || n === undefined ? '—' : `Bs ${n.toLocaleString('es-BO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  iniciales(nombre: string): string {
    return nombre
      .split(/[\s.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join('');
  }
}
