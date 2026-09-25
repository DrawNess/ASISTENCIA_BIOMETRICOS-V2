import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import type { LoginInput, PermisoClave, Rol, UsuarioSesion } from '@asistencia/shared';

const API = '/api/v1';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);

  readonly usuario = signal<UsuarioSesion | null>(null);
  readonly rol = computed<Rol | null>(() => this.usuario()?.rol ?? null);

  /** "Puedo hacer esto?" segun los permisos efectivos de la sesion (ADR-029). Reactivo: lee la senal. */
  tiene(clave: PermisoClave): boolean {
    return this.usuario()?.permisos?.includes(clave) ?? false;
  }

  /** Restaura la sesion desde la cookie (GET /auth/me). */
  async cargarSesion(): Promise<UsuarioSesion | null> {
    try {
      const u = await firstValueFrom(this.http.get<UsuarioSesion>(`${API}/auth/me`));
      this.usuario.set(u);
      return u;
    } catch {
      this.usuario.set(null);
      return null;
    }
  }

  async login(input: LoginInput): Promise<UsuarioSesion> {
    const u = await firstValueFrom(this.http.post<UsuarioSesion>(`${API}/auth/login`, input));
    this.usuario.set(u);
    return u;
  }

  async logout(): Promise<void> {
    await firstValueFrom(this.http.post(`${API}/auth/logout`, {})).catch(() => undefined);
    this.usuario.set(null);
  }
}
