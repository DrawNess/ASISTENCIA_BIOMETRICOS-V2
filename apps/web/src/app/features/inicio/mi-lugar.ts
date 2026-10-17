import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Avatar } from '../../core/avatar';

/** Mi lugar en el organigrama: cargo, area, a quien reporto y quien aprueba mis permisos (/mi-ficha). */
export interface MiLugarDto {
  cargo: string | null;
  area: { nombre: string; color: string | null } | null;
  sucursal: string | null;
  jefeDirecto: { nombres: string; via: string; fotoUrl?: string | null } | null;
  aprueba: { nombres: string; via: string } | null;
}

/** Mi lugar en el equipo, con la salud del organigrama para quien lo administra. */
@Component({
  selector: 'app-mi-lugar',
  imports: [RouterLink, Avatar],
  templateUrl: './mi-lugar.html',
  host: { style: 'display: contents' },
})
export class MiLugar implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  /** Lo trae el Inicio (lo usan tambien Mis solicitudes); null sin cuenta vinculada. */
  readonly lugar = input<MiLugarDto | null>(null);

  /** Salud del organigrama, para quien lo administra. */
  readonly saludOrg = signal<{
    sinUsuarioConGente: Array<{ nombre: string; aCargo: number }>;
    rolJefeSinGente: Array<{ nombreCompleto: string | null; email: string }>;
    sinCargo: number;
  } | null>(null);
  private readonly puedoVerSalud = computed(() => this.auth.tiene('configuracion.gestionar'));

  ngOnInit(): void {
    if (!this.puedoVerSalud()) return;
    void this.api
      .get<{
        sinUsuarioConGente: Array<{ nombre: string; aCargo: number }>;
        rolJefeSinGente: Array<{ nombreCompleto: string | null; email: string }>;
        sinCargo: unknown[];
      }>('/config/flujo-permisos')
      .then((salud) =>
        this.saludOrg.set({
          sinUsuarioConGente: salud.sinUsuarioConGente,
          rolJefeSinGente: salud.rolJefeSinGente,
          sinCargo: salud.sinCargo.length,
        }),
      )
      .catch(() => undefined);
  }

  nombresDe(lista: Array<{ nombre: string }>): string {
    return lista
      .slice(0, 3)
      .map((x) => x.nombre)
      .join(', ');
  }
}
