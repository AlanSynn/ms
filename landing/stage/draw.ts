// One of the figures of the home page: a moving picture, what it does in words, and the paths that were drawn for it.
import type { MovingPicture } from '../../shared/movingPicture';

export type Actor = MovingPicture & { label: string; wheel: NonNullable<MovingPicture['wheel']>; paths: readonly string[] };

/** The path that somebody drew, over the figure. */
export const traceMarkup = (actor: Actor) =>
  `<g class="trace">${actor.paths.map(path => ['edge', 'band', 'core'].map(band => `<path class="${band}" d="${path}" pathLength="1"/>`).join('')).join('')}</g>`;
