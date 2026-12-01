import path from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/** Smoke tests: render the real screens in jsdom with realistic data and fail on any thrown error. */
export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify('test'), __BUILD_DATE__: JSON.stringify('2026-11-24') },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@project/components': path.resolve(__dirname, 'packages/components'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/smoke/**/*.test.tsx'],
    setupFiles: ['tests/smoke/setup.ts'],
    css: false,
    testTimeout: 20000,
  },
});
