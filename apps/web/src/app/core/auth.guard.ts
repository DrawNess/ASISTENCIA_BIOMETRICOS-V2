import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/** Rutas privadas: exige sesion valida, si no manda a /login. */
export const authGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.usuario()) return true;
  const usuario = await auth.cargarSesion();
  return usuario ? true : router.createUrlTree(['/login']);
};

/** /login: si ya hay sesion, directo al inicio. */
export const loginGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const usuario = auth.usuario() ?? (await auth.cargarSesion());
  return usuario ? router.createUrlTree(['/']) : true;
};
