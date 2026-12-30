// Builds the class space site that the class Worker serves at https://motioncraft.org/
// (workers/class/cloudflare.config.ts; docs/class-space.md, Operations): the site build with
// VITE_BASE_PATH=/ and VITE_CLASS_SPACE=1, its bundle budget, and its cache headers.
// Deploy only what this script checked: `bunx cf deploy` in workers/class/, which reads it from dist/.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

const packageJson = JSON.parse(readFileSync('package.json', 'utf8'));
const bunVersion = packageJson.packageManager.replace(/^bun@/, '');
if (process.versions.bun !== bunVersion) {
  throw new Error(`Use repository Bun ${bunVersion}; running ${process.versions.bun ?? 'Node'}.`);
}
// The public feedback endpoint is the one every site build uses.
const feedback = JSON.parse(readFileSync('deploy/cloudflare/builds.json', 'utf8')).environment_variables.VITE_FEEDBACK_ENDPOINT.value;
const env = { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH}`, VITE_BASE_PATH: '/',
  VITE_CLASS_SPACE: '1', VITE_KIT_PILOT: '1', VITE_FEEDBACK_ENDPOINT: feedback };
// A hosting build never inherits a desktop or diagnostics profile, or a credential.
for (const key of ['TAURI_PLATFORM', 'TAURI_DEBUG', 'MOTIONSMITH_SUMMARY', 'MOTIONSMITH_E2E_DIAGNOSTICS',
  'MOTIONSMITH_AUDIT_ISOLATION', 'CF_TOKEN', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_API_KEY', 'CLOUDFLARE_EMAIL',
  'MS_CLOUDFLARE_TOKEN_FILE']) delete env[key];
for (const args of [['install', '--frozen-lockfile'], ['run', 'build'], ['scripts/build-updates.ts', 'https://motioncraft.org/app/'], ['run', 'test:bundle-budget']]) {
  const result = spawnSync(process.execPath, ['--no-env-file', ...args], { env, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
copyFileSync('deploy/class/headers', 'dist/_headers');

const files = directory => readdirSync(directory, { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? files(join(directory, entry.name)) : [join(directory, entry.name)]);
const assets = files('dist');
if (assets.length > 20_000) throw new Error('A Worker version holds at most 20,000 static files.');
for (const file of assets) {
  if (statSync(file).size > 25 * 1024 * 1024) throw new Error(`Static file over 25 MiB: ${file}`);
  if (/\.(?:map|tsx?|exe|dmg|app|zip)$|(?:^|\/)\.(?:env|dev\.vars)/i.test(file)) throw new Error(`Unexpected file: ${file}`);
}
const read = path => readFileSync(path, 'utf8');
if (!read('dist/app/index.html').includes('src="/app/assets/') || read('dist/app/index.html').includes('/ms/')) {
  throw new Error('The class space site serves the app at /app/ under the / base path.');
}
const landing = read('dist/index.html');
if (!landing.includes('data-motioncraft-landing=') || !landing.includes('href="class/privacy/"')) {
  throw new Error('The home page is the landing page of a class space build, and links the class space privacy notice.');
}
for (const page of ['dist/class/index.html', 'dist/class/terms/index.html', 'dist/class/privacy/index.html', 'dist/class/schools/index.html']) {
  if (!existsSync(page)) throw new Error(`Missing ${page}: the teacher page and its policies are part of the site.`);
}
// Cloudflare adds its analytics script to a page unless the page's own header says no-transform.
const headers = read('dist/_headers');
for (const page of assets.filter(file => file.endsWith('.html')).map(file => file.slice('dist'.length))) {
  for (const address of [page.replace(/index\.html$/, ''), page]) {
    const folder = address.match(/^\/(?:(?:class\/)?(?:studies|studio)|lessons|go)\//)?.[0];
    const rules = folder ? [address, folder + '*'] : [address];
    if (!rules.some(rule => headers.includes(`\n${rule}\n  Cache-Control: public, no-cache, no-transform\n`))) throw new Error(`No rule for ${address} in deploy/class/headers.`);
  }
}
console.log(`Class space site: ${assets.length} files; MotionCraft ${packageJson.version}; Bun ${bunVersion}.`);
