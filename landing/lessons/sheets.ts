// Every printed page by its id. A page that a lesson names (landing/lessons/lessons.ts) and that is not here does not compile.
import { catchSheets } from './catch';
import { gearsSheets } from './gears';
import { handSheets } from './hand';
import { idlerSheets } from './idler';
import type { LessonPageId } from './lessons';
import type { LessonSite } from './paper';
import { usSheets } from './us';
import { waveSheets } from './wave';

export const LESSON_SHEETS: Record<LessonPageId, (site: LessonSite) => string> = {
  ...gearsSheets, ...waveSheets, ...idlerSheets, ...handSheets, ...catchSheets, ...usSheets,
};
