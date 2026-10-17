import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ButtonModule } from 'primeng/button';
import { ChartModule } from 'primeng/chart';
import { TableModule } from 'primeng/table';
import { ApiService } from '../../core/api.service';

interface Conteo {
  hoy: number;
  semana: number;
  mes: number;
}

interface Resumen {
  dias: number;
  desde: string;
  personal: number;
  conApp: number;
  activos: { todos: Conteo; app: Conteo; web: Conteo };
  porDia: Array<{ fecha: string; app: number; web: number; eventos: number; errores: number }>;
  pantallas: Array<{ nombre: string; cliente: string; veces: number; personas: number }>;
  acciones: Array<{ nombre: string; cliente: string; veces: number; personas: number }>;
  errores: Array<{ nombre: string; detalle: string | null; cliente: string; veces: number; ultimo: string }>;
  versiones: Array<{ version: string; personas: number }>;
  porArea: Array<{ area: string; personal: number; activos: number; app: number }>;
}

interface Persona {
  id: number;
  nombre: string;
  area: string | null;
  ultimoLogin: string | null;
  ultimoApp: string | null;
  ultimoWeb: string | null;
  diasActivos: number;
  pantallas: number;
  acciones: number;
  errores: number;
  versionApp: string | null;
  celular: string | null;
  pantallaTop: string | null;
}

/** Como se llama cada pantalla para la persona que mira el cuadro (web y app). */
const PANTALLAS: Record<string, string> = {
  '/inicio': 'Inicio',
  '/agenda': 'Agenda',
  '/anuncios': 'Anuncios',
  '/mi-asistencia': 'Mi asistencia',
  '/mi-perfil': 'Mi perfil',
  '/permisos': 'Solicitudes',
  '/permisos/:id': 'Solicitud (detalle)',
  '/permisos/adelantos/:id': 'Anticipo o préstamo (detalle)',
  '/dashboard': 'Dashboard',
  '/reportes': 'Reportes',
  '/timesheet': 'Timesheet',
  '/empleados': 'Empleados',
  '/empleados/:id': 'Empleado (ficha)',
  '/marcas-fuera': 'Marcas de afuera',
  '/descuentos': 'Descuentos',
  '/equipos': 'Biométricos',
  '/configuracion': 'Configuración',
  '/login': 'Inicio de sesión',
  '/registro/asistencia': 'Registro · Asistencia',
  '/registro/permisos': 'Registro · Permisos',
  '/registro/permisos/nueva': 'Nueva solicitud',
  '/registro/equipo': 'Registro · Mi equipo',
  '/perfil': 'Mi perfil',
  '/config': 'Configuración',
  '/buscar': 'Buscar',
  '/equipo': 'Equipo',
};

const ACCIONES: Record<string, string> = {
  marcar: 'Marcar desde el celular',
  'solicitud.enviar': 'Enviar una solicitud',
  'solicitud.aprobar': 'Aprobar una solicitud',
  'solicitud.rechazar': 'Rechazar una solicitud',
  'anuncio.reaccion': 'Reaccionar a un anuncio',
  'anuncio.comentar': 'Comentar un anuncio',
  'historia.ver': 'Ver una historia',
  'tarea.completar': 'Completar una tarea',
  'perfil.qr': 'Abrir el código de acceso',
};

/**
 * Uso de la app y la web (ADR-072): personas activas, pantallas más
 * abiertas, acciones, errores, por área, por versión y persona por persona.
 */
@Component({
  selector: 'app-uso-config',
  imports: [DatePipe, ButtonModule, ChartModule, TableModule],
  templateUrl: './uso-config.html',
})
export class UsoConfig implements OnInit {
  private readonly api = inject(ApiService);

  readonly periodos = [7, 30, 90] as const;
  readonly dias = signal<number>(30);
  readonly resumen = signal<Resumen | null>(null);
  readonly personas = signal<Persona[]>([]);
  readonly cargando = signal(true);

  readonly porcentajeApp = computed(() => {
    const r = this.resumen();
    return r && r.personal > 0 ? Math.round((r.conApp / r.personal) * 100) : 0;
  });

  readonly grafico = computed(() => {
    const r = this.resumen();
    if (!r) return null;
    return {
      labels: r.porDia.map((d) => etiquetaDia(d.fecha)),
      datasets: [
        {
          label: 'En la app',
          data: r.porDia.map((d) => d.app),
          borderColor: '#0a3a8c',
          backgroundColor: 'rgba(10, 58, 140, 0.12)',
          fill: true,
          tension: 0.3,
          pointRadius: 2,
        },
        {
          label: 'En la web',
          data: r.porDia.map((d) => d.web),
          borderColor: '#3fa34d',
          backgroundColor: 'rgba(63, 163, 77, 0.12)',
          fill: true,
          tension: 0.3,
          pointRadius: 2,
        },
        {
          label: 'Errores',
          data: r.porDia.map((d) => d.errores),
          borderColor: '#c62828',
          borderDash: [4, 4],
          fill: false,
          tension: 0.3,
          pointRadius: 2,
        },
      ],
    };
  });

  readonly opciones = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { position: 'bottom' } },
    scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
  };

  async ngOnInit(): Promise<void> {
    await this.cargar();
  }

  async cargar(dias = this.dias()): Promise<void> {
    this.dias.set(dias);
    this.cargando.set(true);
    try {
      const [r, p] = await Promise.all([
        this.api.get<Resumen>('/uso/resumen', { dias }),
        this.api.get<Persona[]>('/uso/personas', { dias }),
      ]);
      this.resumen.set(r);
      this.personas.set(p);
    } finally {
      this.cargando.set(false);
    }
  }

  pantalla(ruta: string | null): string {
    if (!ruta) return '—';
    return PANTALLAS[ruta] ?? ruta;
  }

  accion(nombre: string): string {
    return ACCIONES[nombre] ?? nombre;
  }

  cliente(c: string): string {
    return c === 'movil' ? 'App' : 'Web';
  }
}

/** "2026-10-17" -> "17 oct" */
function etiquetaDia(fecha: string): string {
  const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  return `${Number(fecha.slice(8, 10))} ${meses[Number(fecha.slice(5, 7)) - 1]}`;
}
