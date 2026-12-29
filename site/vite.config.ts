import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  build: { outDir: "../dist/site", emptyOutDir: true, target: "es2023", chunkSizeWarningLimit: 800 },
  preview: { port: 4173, strictPort: true },
});
