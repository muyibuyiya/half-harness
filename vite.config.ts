import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
  remoteBetaVersion: string;
};

const unified = process.env.HH_UNIFIED_BETA === '1';
export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(unified ? pkg.remoteBetaVersion : pkg.version)
  },
  base: './',
  build: {
    outDir: unified ? 'release/.unified-build/dist' : 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: { react: ['react', 'react-dom/client'], icons: ['lucide-react'] }
      }
    }
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true
  }
});
