// Writes the pages of the ready lessons (`lessons/<id>/`) and their short addresses (`go/<word>/`) into a site build
// (docs/lessons.md). scripts/build-landing.ts calls it.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { appLink, goPath } from '../landing/lessons/address';
import { renderGoPage } from '../landing/lessons/go';
import { READY_LESSONS, startTitle } from '../landing/lessons/lessons';
import { renderLessonPage } from '../landing/lessons/page';
import { LESSON_PICTURES } from '../landing/lessons/pictures';
import { siteCss } from './site-css';

export async function buildLessons(version: string, classSpace: boolean) {
  const write = (folder: string, html: string) => {
    mkdirSync(`dist/${folder}`, { recursive: true });
    writeFileSync(`dist/${folder}index.html`, html);
  };
  for (const lesson of READY_LESSONS) {
    write(`lessons/${lesson.id}/`, renderLessonPage(lesson, { version, classSpace }));
    for (const start of lesson.starts) {
      const title = startTitle(lesson, start);
      write(goPath(start.word), renderGoPage(title, appLink('../../', start, false)));
      if (classSpace && !start.cardless) write(goPath(start.word, true), renderGoPage(title, appLink('../../../', start, true)));
    }
  }
  // Whoever types an address without its last word finds the list.
  write('go/', renderGoPage('Ready lessons', '../lessons/'));

  writeFileSync('dist/lessons/lesson.css', await siteCss('landing/lessons/lesson.css'));
  await build({ entryPoints: ['landing/lessons/client.ts'], outfile: 'dist/lessons/lesson.js', bundle: true, minify: true, target: 'es2020' });
  for (const { file } of Object.values(LESSON_PICTURES)) copyFileSync(`landing/images/${file}`, `dist/landing/images/${file}`);
}
