// Builds the feedback relay Worker for the cf CLI (cloudflare.config.ts) with the Cloudflare Vite
// plugin. The Worker serves no static files. Vite's own CORS handling stays off, so local preflight
// requests reach the Worker's origin check as they do in production.
import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';

export default defineConfig({
  publicDir: false,
  server: { cors: false },
  preview: { cors: false },
  plugins: [cloudflare()],
});
