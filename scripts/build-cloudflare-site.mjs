// What Cloudflare builds after every push to main: all of motionsmith.org, which is one page (docs/deployment.md).
import { spawnSync } from 'node:child_process';
import { copyFileSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { SITE, assertSiteEnvironment, assertStaticSiteConfig } from './cloudflare-site-account.mjs';

assertSiteEnvironment();
assertStaticSiteConfig(JSON.parse(readFileSync(SITE.config, 'utf8')));
const bunVersion = JSON.parse(readFileSync('package.json', 'utf8')).packageManager.replace(/^bun@/, '');
if (process.versions.bun !== bunVersion) {
  throw new Error(`Use repository Bun ${bunVersion}; running ${process.versions.bun ?? 'Node'}.`);
}
const env = { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH}` };
for (const key of ['CF_TOKEN', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_API_KEY', 'CLOUDFLARE_EMAIL', 'MS_CLOUDFLARE_TOKEN_FILE']) delete env[key];
for (const args of [['install', '--frozen-lockfile'], ['scripts/build-moved-page.ts']]) {
  const result = spawnSync(process.execPath, ['--no-env-file', ...args], { env, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
for (const rules of ['headers', 'redirects']) copyFileSync(`deploy/cloudflare/${rules}`, `dist/_${rules}`);
