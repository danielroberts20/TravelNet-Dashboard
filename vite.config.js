import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The demo bundle is public. Its env files come ONLY from demo/env, so a developer's .env.local (which holds the
// internal docs address on the Pi) can never leak into it.
export default defineConfig(({ mode }) => ({
  envDir: mode === 'demo' ? 'demo/env' : undefined,
  plugins: [react()],
  build: {
    outDir: 'static/dist',
    emptyOutDir: true,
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
