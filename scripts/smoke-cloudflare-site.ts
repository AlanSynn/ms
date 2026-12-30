// bun scripts/smoke-cloudflare-site.ts [address] asks motionsmith.org, or a preview of it, where each kind of address leads, and
// opens a guide link in a browser that has no projects. tests/browser/moved-page.spec.ts opens the page with projects.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const url = new URL(process.argv[2] ?? 'http://127.0.0.1:8792/');
if (url.pathname !== '/' || url.search || url.username || url.password
  || !((url.protocol === 'http:' && url.hostname === '127.0.0.1')
    || (url.protocol === 'https:' && ['motionsmith.org', 'motionsmith-site.alansynn.workers.dev'].includes(url.hostname)))) {
  throw new Error('Expected the dedicated local preview, workers.dev preview or motionsmith.org root.');
}
const NEW = 'https://motioncraft.org';
const GUIDE = '?lesson=gear-train&assessment=motion-journal';
const answers: { path: string; status: number; leadsTo?: string; cache: string }[] = [];
const ask = async (path: string) => {
  const response = await fetch(new URL(path, url), { redirect: 'manual' });
  const answer = { path, status: response.status, leadsTo: response.headers.get('location') ?? undefined, cache: response.headers.get('cache-control') ?? '' };
  answers.push(answer);
  return { ...answer, text: await response.text() };
};
const expectRedirect = async (path: string, status: number, to: string) => {
  const answer = await ask(path);
  assert.deepEqual([answer.status, answer.leadsTo], [status, to], path);
};

for (const path of ['/', `/${GUIDE}`, '/app/', `/app/${GUIDE}`]) {
  const { status, cache, text } = await ask(path);
  assert.equal(status, 200, `${path} is the page that looks for projects`);
  assert.match(text, /MotionCraft has moved to motioncraft\.org/, path);
  assert.match(cache, /no-cache.*no-transform/, `${path} stays fresh, and Cloudflare adds no script to it`);
}
await expectRedirect(`/app${GUIDE}`, 302, `/app/${GUIDE}`);
for (const path of ['/studies/', '/studio/?view=1', '/landing/downloads/motioncraft-spin-gears-cut-sheet.pdf', '/index.html', '/a-missing-picture.png']) {
  await expectRedirect(path, 301, NEW + path);
}
for (const path of ['/app/files.json', '/app/sw.js', '/app/assets/index-old.js']) {
  assert.equal((await ask(path)).status, 404, `${path} is gone, so the service worker of the app takes itself away`);
}
let version: unknown;
for (const path of ['/version.json', '/app/version.json']) {
  const { status, cache, text } = await ask(path);
  assert.equal(status, 200, path);
  assert.match(cache, /no-store/, `${path} is asked for anew by every open tab`);
  version = JSON.parse(text);
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.route(`${NEW}/**`, route => route.fulfill({ contentType: 'text/html', body: '' }));
  await page.goto(new URL(`/app/${GUIDE}#join=card`, url).href);
  await page.waitForURL(`${NEW}/app/${GUIDE}#join=card`);
} finally { await browser.close(); }

const output = 'artifacts/cloudflare-site/smoke';
mkdirSync(output, { recursive: true });
writeFileSync(`${output}/report.json`, JSON.stringify({ passed: true, url: url.href, version, answers }, null, 2));
console.table(answers);
