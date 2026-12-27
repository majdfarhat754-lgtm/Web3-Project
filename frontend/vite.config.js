import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const { AUTODRIVE_API } = loadEnv(mode, process.cwd(), 'AUTODRIVE_');
  const target = AUTODRIVE_API || 'http://127.0.0.1:8000';
  const remote = target.startsWith('https://');
  if (!remote && target !== 'http://127.0.0.1:8000') {
    throw new Error('Use an HTTPS URL for the shared AutoDrive API.');
  }
  const proxy = {
    '/api/': { target, changeOrigin: remote },
    '/media/': { target, changeOrigin: remote },
  };
  return {
    plugins: [react(), tailwindcss()],
    server: { proxy, strictPort: true },
    preview: { proxy, port: 5173, strictPort: true },
  };
});
