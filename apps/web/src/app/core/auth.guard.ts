import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/** Solo una ruta propia (/algo): nunca otro sitio. */
export function destinoSeguro(url: unknown): string {
  return typeof url === 'string' && /^\/(?![\/\\])/.test(url) ? url : '/';
}

/** Rutas privadas: exige sesion valida, si no manda a /login y guarda adonde iba (returnUrl). */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.usuario()) return true;
  const usuario = await auth.cargarSesion();
  if (usuario) return true;
  const queryParams = state.url && state.url !== '/' ? { returnUrl: state.url } : {};
  return router.createUrlTree(['/login'], { queryParams });
};

/** /login: si ya hay sesion, directo adonde iba (o al inicio). */
export const loginGuard: CanActivateFn = async (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const usuario = auth.usuario() ?? (await auth.cargarSesion());
  return usuario ? router.parseUrl(destinoSeguro(route.queryParamMap.get('returnUrl'))) : true;
};
