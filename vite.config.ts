import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  base: '/',
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:4100',
        changeOrigin: true,
      },
      '/realtime': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:4100',
        changeOrigin: true,
        ws: false,
      },
    },
  },
  preview: {
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:4100',
        changeOrigin: true,
      },
      '/realtime': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:4100',
        changeOrigin: true,
        ws: false,
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
