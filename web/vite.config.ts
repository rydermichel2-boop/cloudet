import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    // En desarrollo, /api va al backend. En el VPS lo resuelve el proxy inverso.
    proxy: { '/api': process.env.API_URL ?? 'http://localhost:3000' },
    fs: { allow: ['..'] },
  },
});
