// One stylesheet of the pages beside the app: the frame that they share (landing/landing.css), the styles of its own, and the
// app's tokens that both name. It is served one folder below the site's root, where the font is one level up.
import { transform } from 'esbuild';
import { readFileSync } from 'node:fs';
import { chromeTokens } from '../landing/tokens';

export const siteCss = async (file: string) => {
  const css = readFileSync('landing/landing.css', 'utf8').replace("url('app/", "url('../app/") + readFileSync(file, 'utf8');
  return (await transform(chromeTokens(readFileSync('index.html', 'utf8'), css, file) + css, { loader: 'css', minify: true, target: 'es2020' })).code;
};
