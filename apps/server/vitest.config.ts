import { defineConfig } from 'vitest/config';
import { typescriptTransform } from './test/typescript-transform.js';

export default defineConfig({
  plugins: [typescriptTransform()],
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['src/**/*.spec.ts', '../../test/unit/**/*.spec.ts'],
    setupFiles: ['../../test/server/setup-env.ts'],
    testTimeout: 10000,
    hookTimeout: 10000,
  },
});
