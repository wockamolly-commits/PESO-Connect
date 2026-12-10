import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    open: true,
    // Phone testing through a temporary Cloudflare tunnel (dev server only).
    allowedHosts: ['.trycloudflare.com'],
    // With VITE_SUPABASE_URL=same-origin (see src/config/supabase.js) the app
    // reaches the local Supabase stack through the dev server, so a phone on a
    // tunnel needs only one address. Dev server only; builds are unaffected.
    proxy: Object.fromEntries(
      ['/rest/v1', '/auth/v1', '/storage/v1', '/functions/v1', '/realtime/v1'].map((path) => [
        path,
        { target: 'http://127.0.0.1:54321', changeOrigin: true, ws: path === '/realtime/v1' },
      ]),
    ),
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.js'],
    css: true,
    exclude: ['node_modules', '.worktrees/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      exclude: [
        'node_modules/',
        'src/test/',
        'src/config/firebase.js',
        'src/config/supabase.js',
        '*.config.js'
      ]
    }
  }
})
