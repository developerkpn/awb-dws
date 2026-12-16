import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  plugins: [tailwindcss(), react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5174,
    proxy: {
      '/api': process.env.SITE_API_URL ?? 'http://127.0.0.1:4000',
      '/cctv-stream': process.env.SITE_API_URL ?? 'http://127.0.0.1:4000',
    },
  },
})
