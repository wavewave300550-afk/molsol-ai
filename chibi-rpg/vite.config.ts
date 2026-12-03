/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// Relative base so the built game runs from any folder or static host.
export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
