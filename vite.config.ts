import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // Em dev, o front chama /api e o proxy repassa para as funções
      // serverless locais (rode `vercel dev`) ou para a URL de produção.
      '/api': 'http://localhost:3000',
    },
  },
});
