import { cpSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const pdfAssets = ['cmaps', 'standard_fonts', 'wasm', 'iccs'];
const distribution = resolve('node_modules/pdfjs-dist');

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'local-pdf-resources',
      buildStart() {
        // Vite copies the public directory into the production build.
        for (const name of pdfAssets) {
          const source = resolve(distribution, name);
          if (existsSync(source)) cpSync(source, resolve('public/pdfjs', name), { recursive: true });
        }
      },
    },
  ],
  server: {
    port: Number(process.env.PAPER_WEB_PORT ?? 5173),
    proxy: { '/api': { target: `http://127.0.0.1:${process.env.PAPER_PORT ?? 4317}`, changeOrigin: true } },
  },
});
