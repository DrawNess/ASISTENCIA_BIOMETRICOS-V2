import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { anios, conSaldo, dias, fechaCorta, filasKardex, textoAntiguedad, type DetalleVacacionDto, type VacacionesDto } from './vacaciones-modelo';

/**
 * Kardex historico individual de vacaciones para imprimir y firmar (ADR-060),
 * como la hoja que arma RRHH a mano: los datos de la persona, el resumen
 * gestion por gestion, el detalle de cada vacacion y el saldo que el
 * colaborador reconoce con su firma. Usa las clases de la hoja de permiso.
 * Quien no puede ver su saldo (ADR-076) no tiene hoja: la imprime RRHH.
 */
@Component({
  selector: 'app-vacacion-kardex',
  imports: [RouterLink],
  templateUrl: './vacacion-kardex.html',
})
export class VacacionKardex implements OnInit {
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);

  readonly empleadoId = Number(this.route.snapshot.paramMap.get('empleadoId'));
  readonly datos = signal<DetalleVacacionDto | null>(null);
  readonly error = signal(false);
  readonly sinSaldo = signal(false);
  readonly impreso = new Date();

  readonly dias = dias;
  readonly anios = anios;
  readonly fechaCorta = fechaCorta;
  readonly textoAntiguedad = textoAntiguedad;

  readonly kardex = computed(() => {
    const d = this.datos();
    return d ? filasKardex(d) : [];
  });

  async ngOnInit(): Promise<void> {
    try {
      const d = await this.api.get<VacacionesDto>(`/vacaciones/${this.empleadoId}`);
      if (conSaldo(d)) this.datos.set(d);
      else this.sinSaldo.set(true);
    } catch {
      this.error.set(true);
    }
  }

  imprimir(): void {
    window.print();
  }
}
