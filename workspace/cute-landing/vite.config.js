import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Allow preview through ngrok tunnels (app-10001/app-10002).
    allowedHosts: ['.ngrok-free.app'],
  },
})
