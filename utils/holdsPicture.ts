import type { BodyPartLayer, ProjectState } from '../types';

/** The app drew a flat picture of this one form for each piece of its starter figure: one shape in one color. */
const DRAWN_BY_THE_APP = /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 [\d.]+ [\d.]+"><(?:path d="[MLZ\d. -]+"|rect width="100%" height="100%" rx="18") fill="(#[\da-f]{3,8})"\/><\/svg>$/i;
const OF_THE_APP = 'data:image/svg+xml;utf8,';

/** The color of a picture that the app drew itself, and nothing for one from a file. */
const colorDrawnByTheApp = (picture: string): string | undefined => {
    if (!picture.startsWith(OF_THE_APP)) return undefined;
    try {
        return DRAWN_BY_THE_APP.exec(decodeURIComponent(picture.slice(OF_THE_APP.length)))?.[1];
    } catch {
        return undefined;
    }
};

/** The color of a piece or an object below its paint: a flat picture lies over the base color, until somebody clears it. */
export const pieceColor = ({ fillColor, textureUrl, artwork }: Pick<BodyPartLayer, 'fillColor' | 'textureUrl' | 'artwork'>): string =>
    (textureUrl && (!artwork || artwork.sourceImage) && colorDrawnByTheApp(textureUrl)) || fillColor;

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
    ].some(picture => Boolean(picture) && !colorDrawnByTheApp(picture!));
