import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const django = 'http://127.0.0.1:8000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      // Account and inventory requests share Django's session and SMTP configuration.
      '/api/': { target: django, changeOrigin: false },
      '/media/': { target: django, changeOrigin: false },
    },
  },
});
