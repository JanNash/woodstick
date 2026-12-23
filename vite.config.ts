import { defineConfig } from 'vite';

export default defineConfig({
  // Missing files get a 404 instead of index.html (content loader reports 'File not found').
  appType: 'mpa',
  build: {
    target: 'es2022',
    sourcemap: true,
    // audio-test.html: the surround test for people with 5.1/7.1 speakers (plan M10).
    rolldownOptions: { input: ['index.html', 'audio-test.html'] },
  },
});
