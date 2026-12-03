import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: ['es2020', 'safari14', 'chrome87', 'firefox78'] },
})
