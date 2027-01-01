// The gallery (docs/class-space.md, Gallery): what the app and the pages send to the class Worker and get back. Pure data; the
// Worker checks what arrives (its galleryInput.ts). A child may put a work in without anybody looking first, so
// nothing in a work is free text: its title is made of the words below, its picture is checked by `parsePicture`, and its
// project goes through `galleryCopy`.

const MIB = 1024 * 1024;
export const GALLERY_LIMITS = Object.freeze({
  /** One work: its picture and its project, as JSON. Most have 10 to 40 kB and 50 to 300 kB. */
  pictureBytes: 600_000,
  projectBytes: 2 * MIB,
  bodyBytes: 3 * MIB,
  /** A school is one network: six classes of 30 can each put in a work on one day, and 20 more. */
  worksPerNetworkPerDay: 200,
  reportsPerNetworkPerDay: 20,
  /** Mails to the keeper. Whatever is reported after them waits on the keeper's page without one. */
  mailsPerDay: 20,
  worksPerDay: 1_000,
  works: 20_000,
  /** How many a page asks for at a time. */
  page: 12,
  /** How many the home page shows. */
  home: 3,
  /** How many works of its own a computer asks about at a time. */
  own: 50,
});
/** A work leaves the gallery this many calendar months after it came. */
export const GALLERY_MONTHS = 13;

// No word may hurt together with any other or with any drawing, so none is used to call somebody names, none is about a body, and
// nobody hits, bites or falls.
const PEOPLE = ['Someone', 'Astronaut', 'Ballerina', 'Dancer', 'Drummer', 'Explorer', 'Firefighter', 'Gymnast', 'Knight', 'Magician', 'Pirate', 'Skater', 'Soccer player', 'Superhero', 'Swimmer'] as const;
const OTHERS = [
  'Robot', 'Bear', 'Bee', 'Bird', 'Butterfly', 'Cat', 'Crab', 'Dinosaur', 'Dog', 'Dolphin', 'Dragon', 'Duck', 'Elephant', 'Fish', 'Fox', 'Giraffe', 'Horse', 'Kangaroo', 'Lion',
  'Octopus', 'Owl', 'Penguin', 'Rabbit', 'Tiger', 'Turtle', 'Unicorn', 'Boat', 'Car', 'Digger', 'Fire truck', 'Flower', 'Machine', 'Plane', 'Rocket', 'Star', 'Sun', 'Train', 'Tree', 'Windmill',
] as const;
export const GALLERY_WHO: readonly string[] = [...PEOPLE, ...OTHERS];
export const GALLERY_DOES: readonly string[] = [
  'moves', 'waves', 'says hello', 'dances', 'jumps', 'hops', 'spins', 'goes round and round', 'walks', 'runs', 'marches', 'takes a step', 'kicks a ball', 'skates', 'climbs', 'flies',
  'flaps', 'swims', 'rows', 'drives', 'digs', 'lifts', 'juggles', 'swings to and fro', 'reaches up', 'cheers', 'claps', 'nods', 'bows', 'plays the drums', 'conducts', 'paints',
  'opens and closes', 'roars', 'breathes fire', 'rushes to help',
];
export type GalleryTitle = { who: string; does: string };
/** "Robot that waves", "Ballerina who spins". */
export const galleryTitle = ({ who, does }: GalleryTitle) => `${who} ${(PEOPLE as readonly string[]).includes(who) ? 'who' : 'that'} ${does}`;

/** The mechanisms that the app offers, with its own names for them (utils/mechanismTemplates.ts). */
export const GALLERY_MECHANISMS = { '4bar': 'Four-bar linkage', gear: 'Gear train', gear_linkage: 'Gear linkage' } as const;
export type GalleryMechanism = keyof typeof GALLERY_MECHANISMS;
export const isGalleryMechanism = (value: unknown): value is GalleryMechanism => typeof value === 'string' && Object.keys(GALLERY_MECHANISMS).includes(value);

export const GALLERY_REPORTS = {
  unkind: 'It is unkind',
  children: 'It is not for children',
  person: 'It shows a name or a real person',
  mine: 'It is mine and should go',
} as const;
export type GalleryReport = keyof typeof GALLERY_REPORTS;

/** `waiting` for the teacher, `shown`, or `reported` and hidden until the keeper of the gallery looked at it. */
export type GalleryState = 'waiting' | 'shown' | 'reported';
export type GalleryWork = GalleryTitle & { id: string; mechanism: GalleryMechanism; copies: number };
/** To the computer or the group that put it in. `projectId` is the class project it was made from. */
export type OwnGalleryWork = GalleryWork & { state: GalleryState; projectId: string | null };
/** To the teacher of its class. */
export type ClassGalleryWork = OwnGalleryWork & { groupName: string };
/** To the keeper of the gallery: why others reported it, and whether the keeper kept it before. */
export type KeeperGalleryWork = GalleryWork & { state: GalleryState; reports: number; reasons: GalleryReport[]; kept: boolean };

export type GalleryOrder = 'new' | 'copied';
export type GalleryListResponse = { works: GalleryWork[]; more?: string };
export type GalleryWorkResponse = { work: GalleryWork };
export type GalleryCopyResponse = { work: GalleryWork; project: unknown };
export type GalleryPutResponse = { work: OwnGalleryWork };
/** `classAllows` comes only to a computer with a group card: whether its class puts works in the gallery. */
export type GalleryOwnResponse = { works: OwnGalleryWork[]; classAllows?: boolean };
export type GalleryKeeperResponse = { reported: KeeperGalleryWork[]; works: KeeperGalleryWork[]; more?: string };

/** The computer makes both itself and keeps them first, so that it can send a work again and can always take it down. */
export type GalleryKey = { id: string; secret: string };
/** `projectId` names the class project, when a group puts it in. */
export type GalleryPut = GalleryKey & GalleryTitle & { projectId?: string; picture: unknown; project: unknown };

/** An address, or the way from a page to the site's root, which can be empty. */
const siteUrl = (site: string) => site === '' || site.endsWith('/') ? site : `${site}/`;
/** A work by itself, large. */
export const galleryUrl = (site: string, id = '') => `${siteUrl(site)}gallery/${id ? `#${id}` : ''}`;
/** Opens a copy of it in the app. */
export const galleryCopyUrl = (site: string, id: string) => `${siteUrl(site)}app/#gallery=${id}`;
