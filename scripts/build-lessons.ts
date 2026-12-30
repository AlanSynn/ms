// Writes the short addresses of the ready lessons (`go/<word>/`) into a site build. scripts/build-landing.ts calls it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { goPath } from '../landing/lessons/address';
import { appHref, renderGoPage } from '../landing/lessons/go';
import { READY_LESSONS } from '../landing/lessons/lessons';

export function buildLessons(classSpace: boolean) {
  const write = (folder: string, html: string) => {
    mkdirSync(`dist/${folder}`, { recursive: true });
    writeFileSync(`dist/${folder}index.html`, html);
  };
  for (const lesson of READY_LESSONS) {
    for (const start of lesson.starts) {
      write(goPath(start.word), renderGoPage(lesson.title, appHref(start, 2, false)));
      if (classSpace && !start.cardless) write(goPath(start.word, true), renderGoPage(lesson.title, appHref(start, 3, true)));
    }
  }
  // Whoever types the address without its last word finds the list on the home page.
  write('go/', renderGoPage('Ready lessons', '../#lessons'));
}
