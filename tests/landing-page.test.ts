import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { APP_HREF, LANDING_FORWARDED_QUERY_KEYS, landingForwarderScript, renderLandingPage } from '../landing/page';

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const css = read('landing/landing.css');
const html = renderLandingPage({ version: '9.8.7', css });

// The page is one plain document: English, one h1, a skip link to main.
assert.ok(html.startsWith('<!DOCTYPE html>\n<html lang="en">'));
assert.equal(html.match(/<h1[\s>]/g)?.length, 1, 'one h1');
assert.match(html, /<a class="skip-link" href="#main">/);
assert.match(html, /<main id="main">/);
assert.match(html, /data-motioncraft-landing="9\.8\.7"/);
assert.match(html, /MotionCraft v9\.8\.7/);
assert.doesNotMatch(html, new RegExp('[\\u1100-\\u11ff\\u3130-\\u318f\\uac00-\\ud7af]'), 'English only');
assert.doesNotMatch(html, new RegExp(['Motion', 'Smith'].join('')), 'the product is MotionCraft');
assert.equal(APP_HREF, 'app/');
assert.match(html, /<a class="button primary" href="app\/">Open MotionCraft<\/a>/);
assert.equal(html.match(/class="button primary"/g)?.length, 1, 'one solid primary action');

// Every address is relative, so the same page works at /ms/ and at a site root,
// and nothing loads from another site.
for (const [, attribute, value] of html.matchAll(/\s(href|src)="([^"]*)"/g)) {
  assert.doesNotMatch(value, /^\//, `${attribute}="${value}" must not be root-relative`);
  if (attribute === 'src') assert.doesNotMatch(value, /^[a-z]+:/i, `${value} must be local`);
}
assert.doesNotMatch(html, /<link[^>]+href="https?:/i, 'no external stylesheets, fonts, or icons');
assert.doesNotMatch(css, /url\(\s*['"]?(?:https?:|\/)/i, 'CSS loads only relative files');
assert.match(css, /url\('app\/fonts\/atkinson-hyperlegible-next-latin\.woff2'\)/, 'the landing reuses the app font file');

// The forwarder runs before anything else and hands app links to app/.
assert.ok(html.indexOf('<script>') < html.indexOf('<title>'), 'the forwarder runs first');
const forward = (search: string, hash = '') => {
  let target: string | undefined;
  const location = { search, hash, replace: (url: string) => { target = url; } };
  new Function('location', 'URLSearchParams', landingForwarderScript())(location, URLSearchParams);
  return target;
};
assert.equal(forward('?assessment=motion-journal'), 'app/?assessment=motion-journal');
assert.equal(forward('?assessmentKey=motion-journal'), 'app/?assessmentKey=motion-journal');
assert.equal(forward('?lesson=waving-arm', '#top'), 'app/?lesson=waving-arm#top');
assert.equal(forward('?_rs=abc'), 'app/?_rs=abc', 'an update reload from a tab opened at the old address reaches the app');
assert.equal(forward('?_rs=abc&_ms_boot_retry=1'), 'app/?_rs=abc&_ms_boot_retry=1');
assert.equal(forward(''), undefined);
assert.equal(forward('?ref=newsletter'), undefined, 'other queries stay on the landing page');
// Every query key the app reads is forwarded.
assert.match(read('utils/classroomContent.ts'), /params\.get\('assessment'\) \?\? params\.get\('assessmentKey'\)/);
assert.match(read('hooks/useUpdateCheck.ts'), /searchParams\.set\('_rs'/);
assert.match(read('index.html'), /var RETRY_PARAM = '_ms_boot_retry';/);
assert.deepEqual([...LANDING_FORWARDED_QUERY_KEYS].sort(), ['_ms_boot_retry', '_rs', 'assessment', 'assessmentKey', 'lesson']);

// Pull-request CI and the tag release both exercise the landing page and the
// app address on the production preview.
for (const workflow of ['.github/workflows/ci.yml', '.github/workflows/deploy.yml']) {
  assert.match(read(workflow), /PLAYWRIGHT_SERVER: preview[\s\S]*bunx playwright test tests\/browser\/landing\.spec\.ts/, `${workflow} runs the landing browser check`);
}
assert.match(read('package.json'), /vite build && bun scripts\/build-landing\.ts && /, 'the site build writes the landing page after the app');
assert.doesNotMatch(JSON.parse(read('package.json')).scripts['build:tauri-frontend'], /build-landing/, 'desktop builds contain only the app');

// A built site (bun run build) serves the landing page at the root and the app
// under app/; every address the landing page names exists in the build.
const dist = join(root, 'dist');
if (existsSync(join(dist, 'app', 'index.html'))) {
  const built = readFileSync(join(dist, 'index.html'), 'utf8');
  assert.match(built, /data-motioncraft-landing="\d+\.\d+\.\d+"/, 'dist/index.html is the landing page');
  assert.match(readFileSync(join(dist, 'app', 'index.html'), 'utf8'), /class="boot-version"/, 'dist/app/index.html is the app');
  assert.deepEqual(JSON.parse(readFileSync(join(dist, 'version.json'), 'utf8')), JSON.parse(readFileSync(join(dist, 'app', 'version.json'), 'utf8')),
    'the root version.json names the same release as the app');
  const addresses = [...built.matchAll(/\s(?:href|src)="([^"#?]+)[^"]*"/g)].map(([, value]) => value)
    .concat([...built.matchAll(/url\('([^']+)'\)/g)].map(([, value]) => value))
    .filter(value => !/^[a-z]+:/i.test(value));
  assert.ok(addresses.length > 0);
  for (const address of addresses) {
    const file = join(dist, address === './' ? 'index.html' : address.endsWith('/') ? `${address}index.html` : address);
    assert.ok(existsSync(file) && statSync(file).isFile(), `${address} exists in the build`);
  }
}

console.log('landing page contract passed');
