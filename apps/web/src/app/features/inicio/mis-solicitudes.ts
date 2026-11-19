import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { textoDuracion } from '@asistencia/shared';
import { ApiService } from '../../core/api.service';
import type { PermisoInicio } from './inicio-util';

interface AdelantoEnCurso {
  id: number;
  monto: number;
  cuotas: number;
  estado: string;
  creado: string;
}

interface HoraExtraEnCurso {
  id: number;
  fecha: string;
  horasPedidas: number;
  estado: string;
  creado: string;
}

interface Fila {
  clave: string;
  icono: string;
  color: 'azul' | 'verde' | 'violeta' | 'naranja';
  titulo: string;
  detalle: string;
  espera: string;
  ruta: string;
  params: Record<string, string> | null;
  creado: string;
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const BS = new Intl.NumberFormat('es-BO', { maximumFractionDigits: 2 });

/**
 * Mis solicitudes en curso (2026-10-16): lo que pedi y todavia espera a
 * alguien, con quien lo tiene ahora. Permisos y vacaciones llegan del Inicio;
 * anticipos, prestamos y horas extra se piden aca. Sin nada en curso, no se
 * muestra.
 */
@Component({
  selector: 'app-mis-solicitudes',
  imports: [RouterLink],
  templateUrl: './mis-solicitudes.html',
  host: { style: 'display: contents' },
})
export class MisSolicitudes implements OnInit {
  private readonly api = inject(ApiService);

  readonly permisos = input<PermisoInicio[]>([]);
  /** Quien aprueba mis permisos (Mi lugar en el equipo), para decir "Espera a ...". */
  readonly aprueba = input<string | null>(null);

  private readonly adelantos = signal<AdelantoEnCurso[]>([]);
  private readonly horas = signal<HoraExtraEnCurso[]>([]);

  readonly filas = computed<Fila[]>(() => {
    const filas: Fila[] = [];
    for (const p of this.permisos()) {
      if (p.estado !== 'solicitado' && p.estado !== 'aprobado_jefe') continue;
      const directoARrhh =
        p.aprobadorUsuarioIds !== undefined && p.aprobadorUsuarioIds.length === 0;
      const tipo = tipoPermiso(p.tipo);
      filas.push({
        clave: `p${p.id}`,
        ...tipo,
        detalle:
          rango(p.fechaDesde, p.fechaHasta) + (textoDuracion(p) ? ` (${textoDuracion(p)})` : ''),
        espera:
          p.estado === 'solicitado' && p.vistoBueno === 'pendiente'
            ? `Espera el visto bueno${p.vistoBuenoVia ? ` (${p.vistoBuenoVia})` : ' de tu sede'}`
            : p.estado === 'aprobado_jefe'
              ? // RR.HH. confirma, firmas la hoja y RR.HH. la registra (ADR-100).
                !p.confirmadoEn
                ? 'Aprobada · RR.HH. la confirma'
                : p.hojaFirmada
                  ? 'Hoja enviada · RR.HH. la registra'
                  : 'Confirmada · firma la hoja y envíala'
              : directoARrhh
                ? 'Espera a RR.HH.'
                : `Espera a ${this.aprueba() ?? 'tu jefe'}`,
        ruta: `/permisos/${p.id}`,
        params: null,
        creado: p.creado ?? p.fechaDesde,
      });
    }
    for (const a of this.adelantos()) {
      if (a.estado !== 'solicitado') continue;
      filas.push({
        clave: `a${a.id}`,
        icono: 'pi pi-wallet',
        color: 'naranja',
        titulo: a.cuotas > 1 ? 'Préstamo' : 'Anticipo',
        detalle: `Bs ${BS.format(a.monto)}${a.cuotas > 1 ? ` en ${a.cuotas} cuotas` : ''}`,
        espera: 'Espera a RR.HH.',
        ruta: `/permisos/adelantos/${a.id}`,
        params: null,
        creado: a.creado,
      });
    }
    for (const h of this.horas()) {
      if (h.estado !== 'solicitada') continue;
      filas.push({
        clave: `h${h.id}`,
        icono: 'pi pi-clock',
        color: 'violeta',
        titulo: 'Horas extra',
        detalle: `${diaCorto(h.fecha)} · ${BS.format(h.horasPedidas)} h`,
        espera: 'Espera a RR.HH.',
        ruta: '/permisos',
        params: { pestana: 'mios' },
        creado: h.creado,
      });
    }
    return filas.sort((x, y) => (x.creado < y.creado ? -1 : 1)).slice(0, 5);
  });

  ngOnInit(): void {
    void this.api
      .get<{ adelantos: AdelantoEnCurso[] }>('/adelantos/mio')
      .then((r) => this.adelantos.set(r.adelantos))
      .catch(() => undefined);
    void this.api
      .get<HoraExtraEnCurso[]>('/horas-extra/mias')
      .then((h) => this.horas.set(h))
      .catch(() => undefined);
  }
}

function tipoPermiso(tipo: string): Pick<Fila, 'icono' | 'color' | 'titulo'> {
  if (tipo === 'vacacion') return { icono: 'pi pi-sun', color: 'verde', titulo: 'Vacación' };
  if (tipo === 'licencia_medica')
    return { icono: 'pi pi-heart', color: 'violeta', titulo: 'Licencia médica' };
  if (tipo === 'a_cuenta_vacacion')
    return { icono: 'pi pi-calendar-minus', color: 'azul', titulo: 'Permiso a cuenta de vacación' };
  if (tipo === 'compensacion')
    return { icono: 'pi pi-star', color: 'azul', titulo: 'Compensación' };
  if (tipo === 'cumpleanos') return { icono: 'pi pi-gift', color: 'azul', titulo: 'Medio día de cumpleaños' };
  return { icono: 'pi pi-calendar-minus', color: 'azul', titulo: 'Permiso' };
}

/** "22 oct", "22 al 24 oct" o "30 oct al 2 nov". */
function rango(desde: string, hasta: string): string {
  const a = new Date(`${desde.slice(0, 10)}T12:00:00`);
  const b = new Date(`${hasta.slice(0, 10)}T12:00:00`);
  if (desde.slice(0, 10) === hasta.slice(0, 10)) return diaCorto(desde);
  if (a.getMonth() === b.getMonth())
    return `${a.getDate()} al ${b.getDate()} ${MESES[b.getMonth()]}`;
  return `${diaCorto(desde)} al ${diaCorto(hasta)}`;
}

function diaCorto(fecha: string): string {
  const d = new Date(`${fecha.slice(0, 10)}T12:00:00`);
  return `${d.getDate()} ${MESES[d.getMonth()]}`;
}
