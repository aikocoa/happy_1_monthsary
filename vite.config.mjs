// Only the four build entries and the neutral HTML shell are web assets.
// The directory is never mounted as a static file server.
import { defineConfig } from 'vite'
import { copyFileSync } from 'node:fs'
export default defineConfig({
  publicDir: false,
  envPrefix: 'NO_CLIENT_ENV_',
  plugins: [
    {
      name: 'neutral-shell',
      closeBundle() {
        copyFileSync('src/index.html', 'dist/index.html')
      },
    },
  ],
  build: {
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 250000,
    rollupOptions: {
      preserveEntrySignatures: 'strict',
      input: { gate: 'src/gate.ts', art: 'src/art.ts' },
      output: { entryFileNames: '[name].js', assetFileNames: '[name][extname]' },
    },
  },
})
