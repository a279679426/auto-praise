import { defineConfig } from 'vitest/config';
import { typescriptTransform } from './test/typescript-transform.js';

export default defineConfig({
  plugins: [typescriptTransform()],
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: [
      'test/**/*.e2e-spec.ts',
      '../../test/integration/**/*.e2e-spec.ts',
    ],
    setupFiles: ['../../test/server/setup-env.ts'],
    testTimeout: 10000,
    hookTimeout: 10000,
  },
});
