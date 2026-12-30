// The short address of a lesson. scripts/build-lessons.ts writes a page at each one that goes straight to the app.

/** `go/gears/`, and `go/gears/card/` for a class whose groups have cards: there the app asks for the card first. */
export const goPath = (word: string, withCard = false) => `go/${word}/${withCard ? 'card/' : ''}`;

/** An address as people type it: `motioncraft.org/go/gears`. */
export const asTyped = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');
