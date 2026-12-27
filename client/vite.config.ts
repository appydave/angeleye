import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { ownNetworkOnly } from './own-network';

// TODO: Update port and proxy target for your project
export default defineConfig({
  plugins: [react(), tailwindcss(), ownNetworkOnly()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@components': path.resolve(__dirname, 'src/components'),
      '@hooks': path.resolve(__dirname, 'src/hooks'),
      '@pages': path.resolve(__dirname, 'src/pages'),
      '@utils': path.resolve(__dirname, 'src/utils'),
      '@contexts': path.resolve(__dirname, 'src/contexts'),
      '@config': path.resolve(__dirname, 'src/config'),
    },
  },
  server: {
    port: 5050,
    strictPort: true,
    host: true,
    allowedHosts: ['mac-mini-m4'],
    proxy: {
      '/api': {
        target: 'http://localhost:5051',
        changeOrigin: true,
        // The server sees this proxy as localhost for everyone; it needs the real address to tell
        // another Mac from this one (see conversation-list/requester.ts)
        xfwd: true,
      },
      '/health': {
        target: 'http://localhost:5051',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://localhost:5051',
        changeOrigin: true,
        ws: true,
      },
      '/mockups': {
        target: 'http://localhost:5051',
        changeOrigin: true,
      },
    },
  },
});
