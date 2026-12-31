import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// Runs the /api/ai serverless function inside `npm run dev`, so the AI
// features work locally without the Vercel CLI. It reads GEMINI_API_KEY from
// .env on the server side only; nothing from .env is added to the page.
function localApi() {
  return {
    name: 'local-api',
    apply: 'serve',
    configureServer(server) {
      const env = loadEnv(server.config.mode, process.cwd(), '')
      if (env.GEMINI_API_KEY && !process.env.GEMINI_API_KEY) process.env.GEMINI_API_KEY = env.GEMINI_API_KEY
      server.middlewares.use('/api/ai', async (req, res) => {
        try {
          const { GET } = await server.ssrLoadModule('/api/ai.js')
          const response = await GET(new Request(new URL(req.originalUrl, 'http://localhost'), { headers: { 'x-forwarded-for': 'local' } }))
          res.statusCode = response.status
          response.headers.forEach((value, key) => res.setHeader(key, value))
          res.end(await response.text())
        } catch (error) {
          res.statusCode = 500
          res.end(JSON.stringify({ error: String(error) }))
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  // Native projects contain copied builds; they are not Vite entry points.
  optimizeDeps: { entries: ['index.html'] },
  server: { watch: { ignored: ['**/ios/**', '**/android/**', '**/public/vision/**'] } },
  plugins: [react(), localApi(), VitePWA({
    disable: process.env.BUILD_TARGET === 'native',
    injectRegister: false,
    registerType: 'prompt',
    includeAssets: ['icon.svg', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png'],
    manifest: {
      id: '/', name: 'Hot Swing', short_name: 'Hot Swing',
      description: 'Analyze your tennis swing and challenge your team.',
      start_url: '/#/app/analyze', scope: '/', display: 'standalone',
      background_color: '#0c0a18', theme_color: '#0c0a18',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
      ],
    },
    workbox: {
      // Large tracking assets cache on first use, rather than delaying install.
      globPatterns: ['**/*.{js,css,html,svg,png,ico,mp3}'],
      globIgnores: ['vision/**/*'],
      navigateFallbackDenylist: [/^\/api\//],
      cleanupOutdatedCaches: true,
      runtimeCaching: [{
        urlPattern: ({ url }) => url.origin === self.location.origin && /^\/(models|vision)\//.test(url.pathname),
        handler: 'CacheFirst',
        options: { cacheName: 'hot-swing-tracking-v1', expiration: { maxEntries: 10 }, cacheableResponse: { statuses: [200] } },
      }],
    },
  })],
})
