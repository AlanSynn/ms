// The moving pictures of the home page as they stand in its HTML: complete without script. landing/stage/client.ts moves them.
import type { ClassroomLessonId } from '../../utils/project';
import { classroomLessonById } from '../../utils/project';
import { APP_HREF, HOME_GUIDES } from '../content';
import { boxOf, pack, pictureMarkup, withTracks } from '../../shared/movingPicture';
import { traceMarkup, type Actor } from './draw';
import { CAST, CAST_SIZE, castActors, guideActor } from './moves';

export const STAGE_SCRIPT = 'landing/stage.js';
/** One of the cast in millimetres, x from its middle: five holes of the board to each side. */
export const CELL = { x: -100, y: -140, width: 200, height: 290 };
/** What the board has beside the first and the last of them, for links that reach further. `.film-board` leaves the same room. */
export const EDGE = 38;
/** The moment of the turn in which everybody is well seen. */
const STILL = 0.55;

const cast = castActors();
const guides = new Map(HOME_GUIDES.map(id => [id, guideActor(id, classroomLessonById(id)!.label)]));

/** What landing/stage/client.ts needs: the same figures with all their positions, packed. */
export type StageData = { cast: Actor[]; size: number; still: number; guides: Record<string, Actor> };
export const stageData = (): StageData => ({
  cast: cast.map(actor => withTracks(actor, pack)), size: CAST_SIZE, still: STILL,
  guides: Object.fromEntries([...guides].map(([id, actor]) => [id, withTracks(actor, pack)])),
});

const cell = (actor: Actor, key: string) =>
  `<svg class="actor" viewBox="${CELL.x} ${CELL.y} ${CELL.width} ${CELL.height}" aria-hidden="true">${pictureMarkup(actor, key, STILL)}${traceMarkup(actor)}</svg>`;

/** The words under the film, one for each of its parts. */
export const BEATS = ['Draw a motion', 'Find the links', 'Build it and turn it'] as const;
const doing = [...new Set(CAST.map(({ does }) => does))];

export const heroStage = (): string => `<div class="film" data-film data-beat="build">
<div class="film-board" role="img" aria-label="People, each moved by their own links. One ${doing.join(', one ')}.">
<svg class="holes" viewBox="${-EDGE} 0 ${CELL.width * CAST_SIZE + 2 * EDGE} ${CELL.height}" preserveAspectRatio="xMinYMin slice" aria-hidden="true"><defs><pattern id="holes" width="20" height="20" y="${-CELL.y % 20 - 10}" x="10" patternUnits="userSpaceOnUse"><circle cx="10" cy="10" r="2"/></pattern></defs><rect x="${-EDGE}" width="100%" height="100%" fill="url(#holes)"/></svg>
${cast.slice(0, CAST_SIZE).map((actor, index) => cell(actor, `cast-${index}`)).join('\n')}
</div>
<div class="film-foot"><ol class="beats">${BEATS.map(beat => `<li>${beat}</li>`).join('')}</ol><div class="film-actions"><button class="button" type="button" hidden data-film-toggle>Pause</button><a class="button" href="${APP_HREF}?person">Pick a person</a></div></div>
</div>`;

export const guideStage = (id: ClassroomLessonId): string => {
  const actor = guides.get(id);
  if (!actor) throw new Error(`${id} has no stage. Add it to HOME_GUIDES.`);
  const [x, y, side] = boxOf(actor);
  return `<div class="stage" data-guide-stage="${id}"><svg viewBox="${x} ${y} ${side} ${side}" role="img" aria-label="${actor.label}: ${classroomLessonById(id)!.outcome.toLowerCase()}">${pictureMarkup(actor, id, 0.1)}</svg></div>`;
};

/** The first two pictures of From a drawing to cardboard: the same person with the drawn path, then with the links that follow it. */
export const stepStage = (step: 'draw' | 'find'): string =>
  `<div class="step-stage" data-step-stage="${step}">${cell(cast[0], `step-${step}`)}</div>`;
