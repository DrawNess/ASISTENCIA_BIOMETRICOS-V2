import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
  provideZoneChangeDetection,
} from '@angular/core';
import {
  type NavigationError,
  provideRouter,
  withNavigationErrorHandler,
  withRouterConfig,
  withViewTransitions,
} from '@angular/router';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { providePrimeNG } from 'primeng/config';
import { MessageService } from 'primeng/api';

import { routes } from './app.routes';
import { GemmatexPreset } from './theme/gemmatex-preset';

/**
 * Despues de un deploy (o de reconstruir dev), una pestaña que ya estaba
 * abierta sigue con la version anterior: los pedazos de la web que pide al
 * cambiar de pantalla ya no existen, y la navegacion falla (en el login se veia
 * "No se pudo iniciar sesion" aunque la clave era correcta). Si falla por eso, se
 * recarga la pagina en esa direccion y llega la version nueva. Una sola vez por
 * direccion cada 30 s, para no quedar recargando si el archivo de verdad falta.
 */
function recargarSiCambioLaVersion(e: NavigationError): void {
  const error = e.error as { message?: unknown } | undefined;
  const texto = String(error?.message ?? e.error ?? '');
  if (!/dynamically imported module|Importing a module script failed|ChunkLoadError/i.test(texto)) return;
  try {
    const clave = 'gx-recarga-version';
    const previa = JSON.parse(sessionStorage.getItem(clave) ?? 'null') as { url: string; en: number } | null;
    if (previa && previa.url === e.url && Date.now() - previa.en < 30_000) return;
    sessionStorage.setItem(clave, JSON.stringify({ url: e.url, en: Date.now() }));
  } catch {
    // Sin sessionStorage (modo privado estricto): se recarga igual.
  }
  window.location.assign(e.url);
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZoneChangeDetection({ eventCoalescing: true }),
    // Con esto el navegador anima el indicador del menu de un item al otro
    // Las pestañas de la página de una persona (/empleados/:id/...) leen el :id del padre (2026-10-20)
    provideRouter(
      routes,
      withViewTransitions(),
      withRouterConfig({ paramsInheritanceStrategy: 'always' }),
      withNavigationErrorHandler(recargarSiCambioLaVersion),
    ),
    provideHttpClient(withFetch()),
    provideAnimationsAsync(),
    providePrimeNG({
      theme: {
        preset: GemmatexPreset,
        options: {
          // tema oscuro: preferencia opcional del usuario (docs/05)
          darkModeSelector: '.dark',
        },
      },
    }),
    MessageService,
  ],
};
