import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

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
  plugins: [react(), localApi()],
})
