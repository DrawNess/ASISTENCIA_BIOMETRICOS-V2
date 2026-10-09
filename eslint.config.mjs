import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.angular/**',
      '**/coverage/**',
      'libs/db/generated/**',
      // apps/web usa la config de eslint de Angular (angular-eslint) propia
      'apps/web/**',
      // La app del celular es Flutter (Dart): se revisa con flutter analyze (ADR-066)
      'apps/movil/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      // libs/domain no puede importar IO (regla de arquitectura, doc 02)
    },
  },
  {
    files: ['libs/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@nestjs/*', '@prisma/*', '@asistencia/db'],
              message: 'libs/domain es puro: sin Nest ni Prisma (doc 02).',
            },
          ],
        },
      ],
    },
  },
  prettier,
);
