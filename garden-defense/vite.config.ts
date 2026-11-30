import { defineConfig } from "vite";

export default defineConfig({
  // Relative asset paths so the build works from any folder or static host.
  base: "./",
  server: { host: true },
  preview: { host: true },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1200,
  },
});
