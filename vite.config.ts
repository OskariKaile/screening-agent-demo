import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The page is built two ways:
//   npm run build        dist/ for local dev: `npm run dev` serves the page and the API (worker/index.ts)
//                        together on http://localhost:4240. `npm run dev:ui` runs only the page (mock mode).
//   npm run build:pages  dist/ for GitHub Pages (oskarikaile.github.io/screening-agent-demo/). The API
//                        stays on the Cloudflare Worker, so the page calls it by its full address.
const PAGES = {
  base: '/screening-agent-demo/',
  apiOrigin: 'https://screening-agent-demo.portawebia.workers.dev',
};

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  base: mode === 'pages' ? PAGES.base : '/',
  define: { __API_ORIGIN__: JSON.stringify(mode === 'pages' ? PAGES.apiOrigin : '') },
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
  test: { include: ['tests/**/*.test.ts'] },
}) as any);
