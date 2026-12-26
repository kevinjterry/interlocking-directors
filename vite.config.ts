import { defineConfig } from 'vite';

export default defineConfig({
  base: '/',
  build: {
    // Source maps would publish local file paths and comments
    sourcemap: false,
    // Inlined files would be blocked by the security headers
    assetsInlineLimit: 0,
    rollupOptions: { input: ['index.html', 'sources.html', '404.html'] },
  },
});
