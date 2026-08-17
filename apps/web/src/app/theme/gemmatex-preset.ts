import { definePreset } from '@primeuix/themes';
import Aura from '@primeuix/themes/aura';

/**
 * Tema PrimeNG pintado con la identidad Gemmatex (docs/05 § 1).
 * El azul de marca #004ab1 es primary.600; navy #00123c cierra la escala.
 */
export const GemmatexPreset = definePreset(Aura, {
  semantic: {
    primary: {
      50: '#eaf1fb',
      100: '#d0e0f7',
      200: '#a6c4ef',
      300: '#7aa6e6',
      400: '#4a83d6',
      500: '#1f65c9',
      600: '#004ab1',
      700: '#003a8a',
      800: '#002c6a',
      900: '#001f4d',
      950: '#00123c',
    },
    colorScheme: {
      light: {
        primary: {
          color: '{primary.600}',
          contrastColor: '#ffffff',
          hoverColor: '{primary.700}',
          activeColor: '{primary.800}',
        },
        highlight: {
          background: '{primary.50}',
          focusBackground: '{primary.100}',
          color: '{primary.700}',
          focusColor: '{primary.800}',
        },
      },
    },
  },
});
