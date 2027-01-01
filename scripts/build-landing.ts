#!/usr/bin/env bun
// Writes the home page at the site root of a site build and the pages beside it. Vite
// builds the app into dist/app (vite.config.ts, motioncraft-site-layout); this script
// owns everything else in dist. A relative-base build (Tauri) keeps the app at
// the dist root and gets no home page.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { renderClassroomsPage } from '../landing/classrooms';
import {
  CLASSROOM_STUDY, DOWNLOAD_DIR, IMAGE_DIR, KIT_DIR, LANDING_IMAGES, LANDING_KIT_GROUPS, enabledLessons, landingExamples,
} from '../landing/content';
import type { ProjectState } from '../types';
import { renderGuidesPage } from '../landing/guides';
import { renderKitPage } from '../landing/kit';
import { renderLessonsPage } from '../landing/lessons/list';
import { renderNotFoundPage } from '../landing/notFound';
import { landingTokens, renderLandingPage } from '../landing/page';
import { CLASSROOMS_HREF, GUIDES_HREF, KIT_HREF, LESSONS_HREF } from '../landing/shell';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { makeBuildPlanCutSvg } from '../utils/buildPlanCutSvg';
import { createCharacterTemplateArtifact } from '../utils/fabrication';
import { makeCharacterTemplatePdfFromBuildPlan } from '../utils/fabricationCustomParts';
import { defaultPhysicalKit } from '../utils/coordinates';
import { createGuideProject } from '../utils/guideFigures';
import { buildGallery } from './build-gallery';
import { buildLessons } from './build-lessons';
import { buildStage } from './build-stage';
import { boardSheetsPdf, kitSheetPdf } from './kit-sheet-pdf';
import { siteCss } from './site-css';

const root = process.cwd();
const dist = join(root, 'dist');
const app = join(dist, 'app');

if (!existsSync(join(app, 'index.html'))) {
  const flat = join(dist, 'index.html');
  if (existsSync(flat) && readFileSync(flat, 'utf8').includes('src="./assets/')) {
    console.log('Relative-base build: the app is the whole package, so there is no landing page.');
    process.exit(0);
  }
  throw new Error('dist/app/index.html is missing. Build the app for a site base first (vite build).');
}

const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };

// An earlier flat build (Tauri, or a release before the home page) may have
// left files at the root; only the app and what this script writes belong there.
for (const entry of readdirSync(dist)) {
  if (entry !== 'app') rmSync(join(dist, entry), { recursive: true, force: true });
}

const write = (path: string, contents: string | Uint8Array) => {
  mkdirSync(dirname(join(dist, path)), { recursive: true });
  writeFileSync(join(dist, path), contents);
};
const copy = (source: string, path: string) => {
  mkdirSync(dirname(join(dist, path)), { recursive: true });
  copyFileSync(join(root, source), join(dist, path));
};

// Tabs still open on the old root address poll version.json there; the copy
// lets them see the new release, and their reload is forwarded to app/.
copyFileSync(join(app, 'version.json'), join(dist, 'version.json'));
copy('resources/icons/web-icon.png', 'landing/icon.png');

const examples = landingExamples();
for (const image of [...Object.values(LANDING_IMAGES), ...examples.map(example => example.image), ...CLASSROOM_STUDY.photos]) {
  copy(`landing/images/${image.file}`, `${IMAGE_DIR}${image.file}`);
}

// Each example's cut sheet is the file Blueprint's Character outlines PDF and
// Download Character SVG produce for the freshly opened guide. An object without
// a character has its cut page of the Build PDF, and Cut pieces SVG.
const cutSheet = (project: ProjectState) => {
  if (project.skeleton) {
    const { characterTemplatePdf, characterTemplateSvg } = createCharacterTemplateArtifact(project);
    return { pdf: characterTemplatePdf, svg: characterTemplateSvg };
  }
  const plan = createBuildPlanV1(project);
  return { pdf: makeCharacterTemplatePdfFromBuildPlan(plan), svg: makeBuildPlanCutSvg(plan) };
};
for (const lesson of enabledLessons()) {
  const { pdf, svg } = cutSheet(createGuideProject(lesson.id));
  const downloads = examples.find(example => example.id === lesson.id)!.downloads;
  write(downloads.pdf, pdf);
  write(downloads.svg, svg);
}
for (const { title, source, file, pdf } of LANDING_KIT_GROUPS.flatMap(group => group.files)) {
  if (source) copy(source, `${KIT_DIR}${file}`);
  if (pdf) write(`${KIT_DIR}${pdf}`, source ? await kitSheetPdf(readFileSync(join(root, source), 'utf8'), `MotionCraft kit: ${title}`)
    : await boardSheetsPdf(defaultPhysicalKit()));
}

// The same rule as vite.config.ts: only a web build with VITE_CLASS_SPACE=1 has the class space.
const classSpace = process.env.VITE_CLASS_SPACE === '1' && process.env.TAURI_PLATFORM === undefined;
const site = { version, classSpace };
// The home page has its styles in it, so that it is there with one request.
const css = ['landing.css', 'home.css', 'stage/stage.css'].map(file => readFileSync(join(root, 'landing', file), 'utf8')).join('').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n{2,}/g, '\n');
write('index.html', renderLandingPage({ ...site, css, tokens: landingTokens(readFileSync(join(root, 'index.html'), 'utf8'), css) }));
await buildStage();
write('landing/pages.css', await siteCss('landing/pages.css'));
write(`${LESSONS_HREF}index.html`, renderLessonsPage(site));
write(`${GUIDES_HREF}index.html`, renderGuidesPage(site));
write(`${KIT_HREF}index.html`, renderKitPage(site));
write(`${CLASSROOMS_HREF}index.html`, renderClassroomsPage(site));
write('404.html', renderNotFoundPage(site, `${process.env.VITE_BASE_PATH ?? '/'}/`.replace(/\/+$/, '/')));
console.log(`Home page and the pages beside it written beside the app (v${version}): ${examples.length} guides, downloads in ${DOWNLOAD_DIR}.`);
if (classSpace) await buildGallery(site);
await buildLessons(version, classSpace);
