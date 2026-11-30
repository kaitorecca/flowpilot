import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Pages: the Acme ERP demo (index.html) and the separate FlowPilot console (admin.html).
export default defineConfig({
  server: { port: 5173, host: 'localhost' },
  build: {
    target: 'es2022',
    rollupOptions: {
      // embed.js: the stable, cross-origin entry any app adds with one <script type="module"> tag.
      input: { main: resolve(import.meta.dirname, 'index.html'), admin: resolve(import.meta.dirname, 'admin.html'), embed: resolve(import.meta.dirname, 'src/flowpilot/embed.js') },
      output: { entryFileNames: (c) => (c.name === 'embed' ? 'embed.js' : 'assets/[name]-[hash].js') },
    },
  },
});
