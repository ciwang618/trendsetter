import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // `dev:api`: the game talks to the Worker from `pnpm --filter worker dev:remote`.
    proxy: {
      '/api': 'http://localhost:8787',
      '/suggest': 'http://localhost:8787',
    },
  },
})
