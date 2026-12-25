// The class space teacher page (docs/class-space.md, "Teacher page"): a small
// separate page at <site base>class/, built into dist/class only for a class
// space site build (scripts/build-class-page.ts). It shares the protocol, the
// request client, and the project file decoding with the app, and none of the
// app's interface. `vite --config vite.class.config.ts` serves it alone; with
// MOTIONCRAFT_CLASS_API set, <site base>api/ goes to a local class Worker.
import path from 'path';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { appFontFace, chromeTokens } from './landing/tokens';
import { POLICY_PAGES, policyHead, renderPolicyPage } from './class/policies';

const packageVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
const root = path.resolve(__dirname, 'class');

// The chrome tokens the stylesheet uses, the app's font, and the landing page's
// icon; all relative to <site base>class/, so the page loads nothing from another site.
const teacherHead = (): Plugin => ({
  name: 'motioncraft-teacher-head',
  transformIndexHtml: {
    order: 'post',
    handler: (html) => {
      const tokens = chromeTokens(readFileSync(path.resolve(__dirname, 'index.html'), 'utf8'),
        readFileSync(path.join(root, 'teacher.css'), 'utf8'), 'class/teacher.css');
      const font = appFontFace('../app/fonts/atkinson-hyperlegible-next-latin.woff2');
      const head = `<link rel="icon" type="image/png" href="../landing/icon.png" />\n    <style>${tokens}${font}</style>`;
      if (!html.includes('<!-- motioncraft-teacher-tokens -->')) throw new Error('class/index.html lost its token marker.');
      return html.replace('<!-- motioncraft-teacher-tokens -->', head);
    },
  },
});

// The dev server answers <site base>class/terms/, class/privacy/, and class/schools/ the way scripts/build-class-page.ts writes them.
const policyPages = (): Plugin => ({
  name: 'motioncraft-policy-pages',
  configureServer: server => {
    server.middlewares.use((request, response, next) => {
      const page = POLICY_PAGES.find(name => request.url?.split('?')[0] === `${server.config.base}${name}/`);
      if (!page) return next();
      const head = policyHead(readFileSync(path.resolve(__dirname, 'index.html'), 'utf8'), readFileSync(path.join(root, 'teacher.css'), 'utf8'));
      response.setHeader('Content-Type', 'text/html; charset=utf-8');
      response.end(renderPolicyPage({ page, version: packageVersion, head }));
    });
  },
});

export default defineConfig(() => {
  const webBase = process.env.VITE_BASE_PATH ?? '/';
  const siteBase = webBase.endsWith('/') ? webBase : `${webBase}/`;
  const classApi = process.env.MOTIONCRAFT_CLASS_API;
  return {
    root,
    base: `${siteBase}class/`,
    publicDir: false as const,
    envDir: __dirname,
    envPrefix: ['VITE_'],
    server: {
      port: 1422,
      strictPort: true,
      proxy: classApi ? { [`${siteBase}api/`]: { target: classApi, changeOrigin: false } } : undefined,
    },
    define: {
      // The project file validation the page shares with the app reads these.
      __APP_VERSION__: JSON.stringify(packageVersion),
      __MOTIONCRAFT_CLASS_SPACE__: 'true',
      __MOTIONCRAFT_KIT_PILOT__: JSON.stringify(process.env.VITE_KIT_PILOT !== '0'),
    },
    plugins: [teacherHead(), policyPages(), react()],
    worker: { format: 'es' as const },
    resolve: { alias: { '@': path.resolve(__dirname, '.') } },
    build: {
      outDir: path.resolve(__dirname, 'dist', 'class'),
      emptyOutDir: true,
      target: 'es2022',
    },
  };
});
