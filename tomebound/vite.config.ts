import { defineConfig } from 'vitest/config';

// `base: './'` keeps every asset path relative, so the built game runs from any
// sub-folder (GitHub Pages, itch.io, a plain static host) without changes.
export default defineConfig({
  base: './',
  server: { host: true },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
