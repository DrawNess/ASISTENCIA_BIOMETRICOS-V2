import { Component, OnInit, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { SelectModule } from 'primeng/select';
import { DatePickerModule } from 'primeng/datepicker';
import { TableModule } from 'primeng/table';
import { ApiService } from '../../core/api.service';

interface Registro {
  id: number;
  cuando: string;
  accion: string;
  entidad: string | null;
  entidadId: string | null;
  usuario: string;
  cambios: string[];
}

interface Respuesta {
  total: number;
  pagina: number;
  porPagina: number;
  registros: Registro[];
}

interface Filtros {
  familias: string[];
  acciones: string[];
  usuarios: Array<{ id: number; nombre: string }>;
}

/** Historial de cambios: quien toco que y cuando. */
@Component({
  selector: 'app-auditoria-config',
  imports: [DatePipe, FormsModule, ButtonModule, SelectModule, DatePickerModule, TableModule],
  templateUrl: './auditoria-config.html',
})
export class AuditoriaConfig implements OnInit {
  private readonly api = inject(ApiService);

  readonly datos = signal<Respuesta | null>(null);
  readonly filtros = signal<Filtros>({ familias: [], acciones: [], usuarios: [] });
  readonly cargando = signal(true);

  familia: string | null = null;
  usuarioId: number | null = null;
  rango: Date[] = [];

  async ngOnInit(): Promise<void> {
    this.filtros.set(await this.api.get<Filtros>('/auditoria/filtros'));
    await this.cargar();
  }

  async cargar(pagina = 1): Promise<void> {
    this.cargando.set(true);
    try {
      const [desde, hasta] = this.rango ?? [];
      this.datos.set(
        await this.api.get<Respuesta>('/auditoria', {
          accion: this.familia ?? undefined,
          usuarioId: this.usuarioId ?? undefined,
          desde: desde ? iso(desde) : undefined,
          hasta: hasta ? iso(hasta) : undefined,
          pagina,
        }),
      );
    } finally {
      this.cargando.set(false);
    }
  }

  limpiar(): void {
    this.familia = null;
    this.usuarioId = null;
    this.rango = [];
    void this.cargar();
  }

  paginas(): number {
    const d = this.datos();
    return d ? Math.max(1, Math.ceil(d.total / d.porPagina)) : 1;
  }
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
