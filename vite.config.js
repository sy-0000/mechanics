import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  base: './',
  server: { host: true, fs: { allow: ['.'] } },
  build: {
    outDir: 'dist', target: 'es2022', chunkSizeWarningLimit: 2500,
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), vr: resolve(import.meta.dirname, 'vr.html'), teacher: resolve(import.meta.dirname, 'teacher.html'), admin: resolve(import.meta.dirname, 'admin.html'), upload: resolve(import.meta.dirname, 'upload.html') } },
  },
});
