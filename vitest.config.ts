import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    setupFiles: ['./tests/setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/backend/**/*.ts', 'src/shared/**/*.ts'],
      exclude: [
        'src/backend/server.ts',
        'src/backend/scripts/**',
        'src/shared/types/**',
      ],
      reporter: ['text', 'json-summary', 'html', 'lcov'],
      thresholds: {
        statements: 30,
        lines: 30,
        functions: 30,
        branches: 60,
      },
    },
  },
  resolve: {
    alias: {
      '@backend': path.resolve(__dirname, 'src/backend'),
      '@shared': path.resolve(__dirname, 'src/shared'),
      '@main': path.resolve(__dirname, 'src/desktop/main'),
      '@renderer': path.resolve(__dirname, 'src/desktop/renderer/src'),
    },
  },
});
