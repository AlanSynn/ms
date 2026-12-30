// The addresses of a lesson. scripts/build-lessons.ts writes a page at each short one that goes straight to the app.
import { ANY_CARD, classJoinUrl } from '../../shared/classProtocol';

/** `go/gears/`, and `go/gears/card/` for a class whose groups have cards: there the app asks for the card first. */
export const goPath = (word: string, withCard = false) => `go/${word}/${withCard ? 'card/' : ''}`;

/** An address as people type it: `motioncraft.org/go/gears`. */
export const asTyped = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

/** What a guide and its questions open in the app. `site` is the address of the site, or the way up to it from a page. */
export const appLink = (site: string, { guide, questions }: { guide?: string; questions?: string }, withCard: boolean) => {
  const link = classJoinUrl(site, null, { lesson: guide, assessment: questions });
  return withCard ? link : link.replace(`#join=${ANY_CARD}`, '');
};
