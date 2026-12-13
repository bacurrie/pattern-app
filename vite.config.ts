import { defineConfig } from 'vite'

// Vite is the only build step. Relative base so the built site works from any folder
// (GitHub Pages project sites, a USB stick, file servers).
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
})
