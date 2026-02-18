import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    proxy: {
      '/auth': 'http://localhost:3001',
      '/products': 'http://localhost:3001',
      '/platforms': 'http://localhost:3001',
      '/sync': 'http://localhost:3001',
      '/reprice': 'http://localhost:3001',
      '/health': 'http://localhost:3001',
    },
  },
});
