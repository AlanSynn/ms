// A question to the gallery (docs/class-space.md, Gallery), from the app and from the pages beside it.
import type { CLASS_API_HEADER, ClassErrorBody } from '../../shared/classProtocol';

// Its type keeps it the same as the Worker's. Importing it would make the protocol one more file of the app.
const HEADER: typeof CLASS_API_HEADER = 'X-MotionCraft-Class';

/** `site` is the way to the site's root. Whatever goes wrong comes back as an error with words for the reader. */
export const askGallery = async <T>(site: string, path: string, body?: unknown): Promise<T> => {
  const answer = await fetch(`${site}api/gallery/${path}`, body === undefined ? { headers: { [HEADER]: '1' } }
    : { method: 'POST', headers: { [HEADER]: '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then(async response => ({ ok: response.ok, said: await response.json() as T & Partial<ClassErrorBody> }), () => undefined).catch(() => undefined);
  if (!answer?.ok) throw new Error(answer?.said.error?.message ?? 'The gallery does not answer. Check the connection.');
  return answer.said;
};
