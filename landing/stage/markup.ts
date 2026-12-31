// The pictures on the home page that move. Without script each one is a complete still picture.
import { enabledLessons } from '../content';
import type { ClassroomLessonId } from '../../utils/project';

/** Where the build writes the script that turns them. */
export const STAGE_SCRIPT = 'landing/stage.js';
export const stageCss = '';

const still = (width: number, height: number, label: string) =>
  `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}"><rect width="${width}" height="${height}" rx="14" fill="#e5e5ea"/></svg>`;

/** The opening, as wide as the page's column. */
export const heroStage = () => still(1056, 400, 'Paper characters, each moved by its own links');
/** A guide of the app with its own parts and its own mechanism. */
export const guideStage = (id: ClassroomLessonId) => still(400, 400, enabledLessons().find(lesson => lesson.id === id)!.label);
/** Draw a path, then find what follows it. */
export const stepStage = (step: 'draw' | 'find') =>
  still(400, 300, step === 'draw' ? 'A paper character and the path that its hand should follow' : 'The links that move the hand along the path');
