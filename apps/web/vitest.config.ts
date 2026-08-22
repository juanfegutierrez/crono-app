import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';

const dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => ({
  resolve: {
    // Espeja el alias `@/*` -> `./*` de tsconfig.json: Next.js lo resuelve
    // solo en su propio build/runtime, pero vitest necesita esta entrada
    // aparte para poder importar directamente un archivo de ruta (como
    // employees-invite-route.test.ts) que usa ese alias.
    alias: {
      '@': dirname,
    },
  },
  test: {
    include: ['**/*.test.ts'],
    testTimeout: 20000,
    setupFiles: ['./vitest.setup.ts'],
    env: loadEnv(mode, process.cwd(), ''),
  },
}));
