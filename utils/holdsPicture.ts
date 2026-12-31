import type { ProjectState } from '../types';

/** The app drew a flat picture of this one form for each piece of its starter figure: one shape in one color. */
const DRAWN_BY_THE_APP = /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 [\d.]+ [\d.]+"><(?:path d="[MLZ\d. -]+"|rect width="100%" height="100%" rx="18") fill="#[\da-f]{3,8}"\/><\/svg>$/i;
const OF_THE_APP = 'data:image/svg+xml;utf8,';

const fromFile = (picture: string | undefined): boolean => {
    if (!picture) return false;
    if (!picture.startsWith(OF_THE_APP)) return true;
    try {
        return !DRAWN_BY_THE_APP.test(decodeURIComponent(picture.slice(OF_THE_APP.length)));
    } catch {
        return true;
    }
};

/**
 * Whether a project holds a picture that came from a file: a photo, or a drawing from another program. Up to 0.0.33 the app
 * took them in for a character and for an object, and every such project still opens. What a student paints is not a picture
 * but strokes (`artwork`), so guides, people and everything made in the app since then hold none. A picture that is hidden, or
 * that a student painted over or cleared, is still in the project and counts.
 */
export const holdsPicture = ({ parts, sceneObjects, characterPackage }: Pick<ProjectState, 'parts' | 'sceneObjects' | 'characterPackage'>): boolean =>
    [
        ...Object.values(parts).flatMap(({ textureUrl, maskUrl }) => [textureUrl, maskUrl]),
        ...Object.values(sceneObjects).map(({ textureUrl }) => textureUrl),
        characterPackage?.sourceTextureUrl, characterPackage?.maskUrl,
    ].some(fromFile);
