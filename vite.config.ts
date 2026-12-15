import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const proxy = { '/api': 'http://127.0.0.1:3000' }

export default defineConfig({
  root: 'web',
  plugins: [react()],
  server: { proxy, strictPort: true, port: 5173, fs: { allow: ['web', 'shared'] } },
  preview: { proxy, strictPort: true, port: 4173 },
  build: { outDir: '../dist/web', emptyOutDir: true },
})
