import { defineConfig } from 'vite';

export default defineConfig({
  // Missing files get a 404 instead of index.html (content loader reports 'File not found').
  appType: 'mpa',
  build: { target: 'es2022', sourcemap: true },
});
