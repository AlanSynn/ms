// Builds the class Worker for the cf CLI (cloudflare.config.ts) with the Cloudflare Vite plugin.
// Its static assets are Vite's publicDir: the class space site that `bun run build:class-site`
// wrote to dist/ for a deploy, and public/ for local development (`cf dev`), which needs no site build.
// Vite's own CORS handling stays off, so local requests reach the Worker's origin checks as in production.
import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  publicDir: mode === 'development' ? '../../public' : '../../dist',
  server: { cors: false },
  preview: { cors: false },
  plugins: [cloudflare()],
}));
