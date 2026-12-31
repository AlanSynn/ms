// The moving pictures of the home page as they stand in its HTML: complete without script. landing/stage/client.ts moves them.
import type { ClassroomLessonId } from '../../utils/project';
import { classroomLessonById } from '../../utils/project';
import { actorMarkup, boxOf, pack, withTracks, type Actor } from './draw';
import { CAST, CAST_SIZE, castActors, guideActor } from './moves';

export const STAGE_SCRIPT = 'landing/stage.js';
/** The guides that stand on the home page, each on a stage of its own. */
export const STAGE_GUIDES: readonly ClassroomLessonId[] = ['flying-bird', 'elephant-trunk', 'spin-gears'];
/** One of the cast in millimetres, x from its middle: five holes of the board to each side. */
const CELL = { x: -100, y: -130, width: 200, height: 280 };
/** The moment of the turn in which everybody is well seen. */
const STILL = 0.55;

const cast = castActors();
const guides = new Map(STAGE_GUIDES.map(id => [id, guideActor(id, classroomLessonById(id)!.label)]));

/** What landing/stage/client.ts needs: the same figures with all their positions, packed. */
export type StageData = { cast: Actor[]; size: number; still: number; guides: Record<string, Actor> };
export const stageData = (): StageData => ({
  cast: cast.map(actor => withTracks(actor, pack)), size: CAST_SIZE, still: STILL,
  guides: Object.fromEntries([...guides].map(([id, actor]) => [id, withTracks(actor, pack)])),
});

const drawn = (actor: Actor) => `<g class="drawn">${actor.paths.map(path => (['edge', 'band', 'core'] as const).map(band => `<path class="${band}" d="${path}" pathLength="1"/>`).join('')).join('')}</g>`;
const cell = (actor: Actor, key: string) =>
  `<svg class="actor" viewBox="${CELL.x} ${CELL.y} ${CELL.width} ${CELL.height}" aria-hidden="true">${actorMarkup(actor, key, STILL)}${drawn(actor)}</svg>`;

/** The words under the film, one for each of its parts. */
export const BEATS = ['Draw a motion', 'Find the links', 'Build it and turn it'] as const;
const doing = [...new Set(CAST.map(({ does }) => does))];

export const heroStage = (): string => `<div class="film" data-film data-beat="build">
<div class="film-board" role="img" aria-label="Paper people, each moved by its own links. One ${doing.join(', one ')}.">
<svg class="holes" viewBox="0 0 ${CELL.width * CAST_SIZE} ${CELL.height}" preserveAspectRatio="xMinYMin slice" aria-hidden="true"><defs><pattern id="holes" width="20" height="20" y="${-CELL.y % 20 - 10}" x="10" patternUnits="userSpaceOnUse"><circle cx="10" cy="10" r="2"/></pattern></defs><rect width="100%" height="100%" fill="url(#holes)"/></svg>
${cast.slice(0, CAST_SIZE).map((actor, index) => cell(actor, `cast-${index}`)).join('\n')}
</div>
<div class="film-foot"><ol class="beats">${BEATS.map(beat => `<li>${beat}</li>`).join('')}</ol><button class="button" type="button" hidden data-film-toggle>Pause</button></div>
</div>`;

export const guideStage = (id: ClassroomLessonId): string => {
  const actor = guides.get(id);
  if (!actor) throw new Error(`${id} has no stage. Add it to STAGE_GUIDES.`);
  const [x, y, side] = boxOf(actor);
  return `<div class="stage" data-guide-stage="${id}"><svg viewBox="${x} ${y} ${side} ${side}" role="img" aria-label="${actor.label}: ${classroomLessonById(id)!.outcome.toLowerCase()}">${actorMarkup(actor, id, 0.1)}</svg></div>`;
};

/** The first two pictures of From a drawing to cardboard: the same person with the drawn path, then with the links that follow it. */
export const stepStage = (step: 'draw' | 'find'): string =>
  `<div class="step-stage" data-step-stage="${step}">${cell(cast[0], `step-${step}`)}</div>`;
