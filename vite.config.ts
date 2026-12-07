import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `npm run dev` builds the page into dist/ and `wrangler dev` serves it together with the API
// (worker/index.ts) on http://localhost:4240. `npm run dev:ui` runs only the page (mock mode).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
  test: { include: ['tests/**/*.test.ts'] },
} as any);
