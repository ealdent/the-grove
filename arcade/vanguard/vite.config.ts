import { defineConfig } from 'vite'
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs'

// Publish a self-contained, relative entry point next to the built game directory.
// Only game/ is generated wholesale. Source and media are never in the output dir.
export default defineConfig({
  root: 'client',
  base: './',
  // Keep multiline GLSL strings escaped in the checked-in production bundle.
  esbuild: { supported: { 'template-literal': false } },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/ws': { target: 'ws://127.0.0.1:8787', ws: true } },
  },
  build: {
    outDir: '../game',
    emptyOutDir: true,
    assetsDir: '',
    target: 'es2022',
    chunkSizeWarningLimit: 800,
  },
  plugins: [
    {
      name: 'arcade-entry',
      apply: 'build',
      writeBundle() {
        const page = readFileSync('game/index.html', 'utf8')
        writeFileSync('index.html', page.replaceAll('="./', '="./game/'))
        unlinkSync('game/index.html')
      },
    },
  ],
})
