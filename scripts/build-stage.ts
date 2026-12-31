// Writes the script that moves the pictures of the home page, with the positions that the app's own solver gives them
// (landing/stage/). scripts/build-landing.ts calls it.
import { build } from 'esbuild';
import { STAGE_SCRIPT, stageData } from '../landing/stage/markup';

export const buildStage = () => build({
  entryPoints: ['landing/stage/client.ts'], outfile: `dist/${STAGE_SCRIPT}`, bundle: true, minify: true, target: 'es2020',
  define: { STAGE_DATA: 'self.STAGE_DATA' }, banner: { js: `self.STAGE_DATA=${JSON.stringify(stageData())};` },
});
