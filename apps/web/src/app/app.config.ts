import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
  provideZoneChangeDetection,
} from '@angular/core';
import { provideRouter, withRouterConfig, withViewTransitions } from '@angular/router';
import { provideHttpClient, withFetch } from '@angular/common/http';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { providePrimeNG } from 'primeng/config';
import { MessageService } from 'primeng/api';

import { routes } from './app.routes';
import { GemmatexPreset } from './theme/gemmatex-preset';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZoneChangeDetection({ eventCoalescing: true }),
    // Con esto el navegador anima el indicador del menu de un item al otro
    // Las pestañas de la página de una persona (/empleados/:id/...) leen el :id del padre (2026-10-20)
    provideRouter(routes, withViewTransitions(), withRouterConfig({ paramsInheritanceStrategy: 'always' })),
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
