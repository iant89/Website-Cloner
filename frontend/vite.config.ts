import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev server proxies the API + WebSocket to the backend (spec §2: separate
// web-frontend and api-server). In production the built frontend is served
// behind nginx/caddy in front of the same API.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
    proxy: {
      '/api': 'http://localhost:8080',
      '/ws': { target: 'ws://localhost:8080', ws: true },
      '/preview': 'http://localhost:8080',
      '/sites': 'http://localhost:8080',
      '/health': 'http://localhost:8080',
    },
  },
  preview: { host: '0.0.0.0', port: 5173, allowedHosts: true },
});
