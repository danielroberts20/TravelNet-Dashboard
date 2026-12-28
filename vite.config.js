import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

// The Pi sends files as they are, so write a .gz beside each script and stylesheet for app.py to serve.
const gzipAssets = () => ({
  name: 'gzip-assets',
  writeBundle({ dir }, bundle) {
    for (const name of Object.keys(bundle).filter((n) => /\.(js|css)$/.test(n))) {
      writeFileSync(join(dir, `${name}.gz`), gzipSync(readFileSync(join(dir, name)), { level: 9 }))
    }
  },
})

// The demo bundle is public. Its env files come ONLY from demo/env, so a developer's .env.local (which holds the
// internal docs address on the Pi) can never leak into it.
export default defineConfig(({ mode }) => ({
  envDir: mode === 'demo' ? 'demo/env' : undefined,
  plugins: [react(), mode !== 'demo' && gzipAssets()],
  build: {
    outDir: 'static/dist',
    emptyOutDir: true,
    // Keep every font a separate file: inlined, all the alphabets would be downloaded with the stylesheet.
    assetsInlineLimit: (file) => (/\.woff2?$/.test(file) ? false : undefined),
    chunkSizeWarningLimit: 600,
  },
  server: {
    proxy: {
      '/api':            'http://localhost:5000',
      '/login':          'http://localhost:5000',
      '/logout':         'http://localhost:5000',
      '/logs/stream':    'http://localhost:5000',
      '/upload/revolut': 'http://localhost:5000',
      '/upload/wise':    'http://localhost:5000',
      '/db/reset':       'http://localhost:5000',
      '/db/table':       'http://localhost:5000',
      '/db/download':    'http://localhost:5000',
      '/manifest.json':  'http://localhost:5000',
      '/static':         'http://localhost:5000',
    },
  },
}))
