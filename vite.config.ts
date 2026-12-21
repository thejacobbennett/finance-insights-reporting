import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react-swc';
import { resolve } from 'path';
import { defineConfig } from 'vite';

import { fontScale } from './tools/fontScale';

// The static build. BASE_PATH is the site's path on GitHub Pages (/<repo>/); "/" locally.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react(), tailwindcss(), fontScale()],
  resolve: { alias: { '@': resolve(import.meta.dirname, 'src') } },
  build: { target: 'es2022' },
  esbuild: { target: 'es2022' },
  optimizeDeps: { esbuildOptions: { target: 'es2022' } },
});
