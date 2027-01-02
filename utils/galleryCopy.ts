// The copy of a project that goes into the gallery: what somebody needs to see it move, change it and build it, and no word that
// a person typed. The app makes it before it sends a work, and the class Worker makes it again of whatever arrives, so nothing
// else can become public. It names every field that stays, and leaves out all others.
import { galleryTitle, isGalleryMechanism, type GalleryMechanism, type GalleryTitle } from '../shared/galleryProtocol';
import type { ArtworkDocument, ArtworkOperation, BodyPartLayer, Bounds, MechanismConfig, Point, ProjectState } from '../types';
import { artworkRevision } from './artwork';
import { pieceColor } from './holdsPicture';
import { builtInKit } from './kitCatalog';
import { parseKitDefinition, type KitDefinition } from './kitDefinition';

/** Reads one value: what stays of it, or undefined where it goes. */
type Read<T = unknown> = (value: unknown) => T | undefined;
type Raw = Record<string, unknown>;

const isRecord = (value: unknown): value is Raw => value !== null && typeof value === 'object' && !Array.isArray(value);
const only = (value: unknown, shape: Record<string, Read>): Raw => {
  const from = isRecord(value) ? value : {};
  return Object.fromEntries(Object.entries(shape).flatMap(([key, read]) => {
    const kept = from[key] === undefined ? undefined : read(from[key]);
    return kept === undefined ? [] : [[key, kept]];
  }));
};
const number: Read<number> = value => typeof value === 'number' && Math.abs(value) <= 1e9 ? value : undefined;
const yesNo: Read<boolean> = value => typeof value === 'boolean' ? value : undefined;
const oneOf = <T extends string | number>(...choices: T[]): Read<T> => value => choices.find(choice => choice === value);
const color: Read<string> = value => typeof value === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value) ? value : undefined;
const list = <T>(read: Read<T>): Read<T[]> => value => Array.isArray(value) ? value.flatMap(item => read(item) ?? []) : undefined;
const numbers = (...keys: string[]) => Object.fromEntries(keys.map(key => [key, number]));
/** All of these numbers, or nothing. */
const every = <T>(...keys: string[]): Read<T> => value => {
  const read = only(value, numbers(...keys));
  return Object.keys(read).length === keys.length ? read as T : undefined;
};
const point = every<Point>('x', 'y');
const frame = every<Bounds>('x', 'y', 'width', 'height');
const place = every('x', 'y', 'rotation', 'scale');
/** The hole or joint of an output: `E`, `B2`, `H2:1:-1`. */
const port: Read<string> = value => typeof value === 'string' && /^(?:[A-Z]\d{0,2}(?::-?\d{1,2}){0,2})?$/.test(value) ? value : undefined;
/** A fit names the board that it was made for, so an unknown name gives way to the same one in both places. */
const board: Read<string> = value => oneOf('letter-15x15-2cm', 'letter-12x12-2cm')(value) ?? 'custom';

// Names and ids of the starter figure and the animals stay, since the app finds the arms and the legs by them. They are made of
// these words, and a name with any other word gives way to a number.
const WORDS = new Set(`near far left right front back upper lower top base bend tip root part piece head neck skull chin ear eye nose trunk torso body tail wing paw
  arm leg hand foot shoulder elbow hip knee bird object box joint motion path mechanism links output driver`.split(/\s+/));
const isPlain = (text: unknown): text is string => typeof text === 'string' && text.length <= 40 && /^[a-z]+(?:(?:, |[ _-])[a-z]+)*(?:[ _-]\d{1,3})?$/i.test(text)
  && text.toLowerCase().split(/[^a-z]+/).every(word => !word || WORDS.has(word));

/** Plain ids for one kind of thing, the same one wherever it is named, and its plain name. */
const plainIds = (kind: string, ids: readonly string[]) => {
  const given = new Map<string, string>();
  const taken = new Set(ids.filter(isPlain));
  let count = 0;
  for (const id of ids) {
    let plain = id;
    if (!isPlain(id)) do plain = `${kind}-${count += 1}`; while (taken.has(plain));
    taken.add(plain);
    given.set(id, plain);
  }
  const idOf: Read<string> = id => typeof id === 'string' ? given.get(id) : undefined;
  const label = `${kind[0].toUpperCase()}${kind.slice(1)}`;
  return { idOf, nameOf: (id: string, name: unknown) => isPlain(name) ? name : `${label} ${[...given.keys()].indexOf(id) + 1}` };
};

const artwork = (value: unknown): ArtworkDocument | undefined => {
  if (!isRecord(value)) return undefined;
  const paintFrame = frame(value.frame);
  if (!paintFrame) return undefined;
  const operations = (list(raw => raw)(value.operations) ?? []).flatMap((raw, index): ArtworkOperation[] => {
    const operation = only(raw, { kind: oneOf('brush', 'erase', 'line', 'rectangle', 'ellipse'), points: list(point), from: point, to: point, width: number, color });
    const { kind, points, from, to, width } = operation;
    const complete = kind === 'brush' || kind === 'erase' ? (points as Point[] | undefined)?.length && width : from && to && (kind !== 'line' || width);
    return kind && complete && (kind === 'erase' || operation.color) ? [{ id: `paint-${index + 1}`, ...operation } as ArtworkOperation] : [];
  });
  const content = { version: 1 as const, frame: paintFrame, operations };
  return { ...content, revision: artworkRevision(content) };
};

/** A ready-made kit has its own words again. A teacher's kit keeps its sizes and loses its names. */
const buildKit = (value: unknown): KitDefinition | undefined => {
  const parsed = parseKitDefinition(value);
  if (!parsed.ok) return undefined;
  const { names: _names, stand, ...kit } = parsed.kit;
  const { name, stand: ownStand, names } = builtInKit(kit.id) ?? {};
  if (name) return { ...kit, name, ...(ownStand ? { stand: ownStand } : {}), ...(names ? { names } : {}) };
  return { ...kit, id: 'own-kit', name: 'Own kit', ...(stand ? { stand: stand.map(({ quantity }, index) => ({ name: `Part ${index + 1}`, quantity })) } : {}) };
};

const entries = (value: unknown): [string, Raw][] => isRecord(value) ? Object.entries(value).filter((entry): entry is [string, Raw] => isRecord(entry[1])) : [];
const inOrder = (order: unknown, ids: readonly string[]) => [...new Set([...(Array.isArray(order) ? order.filter((id): id is string => ids.includes(id)) : []), ...ids])];

/** The copy, or undefined where nothing would move in it, or something moves that the app no longer offers. */
export const galleryCopy = (value: unknown, title: GalleryTitle): Raw | undefined => {
  if (!isRecord(value)) return undefined;
  // Only what is in use: a mechanism that is off, or a path that nothing follows, does not show in the picture.
  const mechanisms = (Array.isArray(value.mechanisms) ? value.mechanisms : []).filter((item): item is Raw => isRecord(item) && item.visible !== false && item.enabled !== false);
  if (!mechanisms.length || !mechanisms.every(({ type }) => isGalleryMechanism(type))) return undefined;
  const outputsOf = (mechanism: Raw) => Array.isArray(mechanism.outputs) ? mechanism.outputs.filter(isRecord) : [];
  const followed = new Set(mechanisms.flatMap(mechanism => [mechanism.targetPathId, ...outputsOf(mechanism).map(({ pathId }) => pathId)]));
  const rawPaths = entries(value.paths).filter(([id]) => followed.has(id));
  const [rawParts, rawObjects, rawJoints] = [entries(value.parts), entries(value.sceneObjects), entries(isRecord(value.skeleton) ? value.skeleton.joints : undefined)];

  const joints = plainIds('joint', rawJoints.map(([id]) => id));
  const pieces = plainIds('piece', rawParts.map(([id]) => id));
  const objects = plainIds('object', rawObjects.map(([id]) => id));
  const paths = plainIds('path', rawPaths.map(([id]) => id));
  const machines = plainIds('mechanism', mechanisms.map(({ id }) => String(id)));
  const target = { targetPartId: pieces.idOf, targetSceneObjectId: objects.idOf, targetAnchorJointId: joints.idOf };
  /** An older file names a part or an object that is not there by an empty text. */
  const partOf: Read<string> = id => id === '' ? '' : pieces.idOf(id);

  const owner = (raw: Raw) => ({
    ...only(raw, { transform: place, zIndex: number, opacity: number, visible: yesNo, locked: yesNo, contourPoints: list(point), contourSource: oneOf('user', 'imported', 'onnx-mask', 'drawn') }),
    ...only({ fillColor: pieceColor(raw as unknown as BodyPartLayer) }, { fillColor: color }),
    // Nobody sees what is painted on a hidden piece, so nobody would know that it goes out.
    ...(raw.visible === false ? {} : only(raw, { artwork })),
  });
  const fit: Read = raw => isRecord(raw) ? only(raw, {
    status: oneOf('unfitted', 'fit', 'closest', 'rejected'), targetPathId: paths.idOf, outputTraceId: port, direction: oneOf(1, -1), kitProfileKey: board,
    ...numbers('phaseOffset', 'error', 'maxError', 'tangentError', 'maxTangentError', 'tolerance'),
  }) : undefined;
  const physicalKit = isRecord(value.settings) ? value.settings.physicalKit : undefined;

  return {
    version: 2,
    metadata: { id: 'gallery', name: galleryTitle(title), createdAt: '2027-01-01T00:00:00.000Z', updatedAt: '2027-01-01T00:00:00.000Z', normalizationScale: 1, status: 'processed' },
    parts: Object.fromEntries(rawParts.map(([id, raw]) => [pieces.idOf(id), {
      id: pieces.idOf(id), name: pieces.nameOf(id, raw.name), ...owner(raw),
      ...only(raw, { anchorJointId: joints.idOf, selectable: yesNo, bounds: frame, localPivotOffset: point, localPivotJointId: joints.idOf }),
    }])),
    partOrder: inOrder(value.partOrder, rawParts.map(([id]) => id)).map(pieces.idOf),
    sceneObjects: Object.fromEntries(rawObjects.map(([id, raw]) => [objects.idOf(id), {
      id: objects.idOf(id), name: objects.nameOf(id, raw.name), ...owner(raw),
      ...only(raw, { shape: oneOf('piggy-bank', 'cloud', 'star', 'block'), bounds: every('width', 'height'), fabrication: oneOf('cuttable', 'decoration'), fasteners: oneOf(2) }),
    }])),
    sceneObjectOrder: inOrder(value.sceneObjectOrder, rawObjects.map(([id]) => id)).map(objects.idOf),
    skeleton: rawJoints.length ? {
      joints: Object.fromEntries(rawJoints.map(([id, raw]) => [joints.idOf(id), {
        id: joints.idOf(id), name: joints.nameOf(id, raw.name), ...only(raw, { position: point, locked: yesNo, bendDirection: number }), parentId: joints.idOf(raw.parentId) ?? null,
      }])),
    } : null,
    paths: Object.fromEntries(rawPaths.map(([id, raw]) => [paths.idOf(id), {
      id: paths.idOf(id), warnings: [],
      ...only(raw, {
        partId: partOf, sceneObjectId: objects.idOf, targetAnchorJointId: joints.idOf, chainRootJointId: joints.idOf, points: list(point), timedPoints: list(every('x', 'y', 'time')),
        ...numbers('smoothness', 'duration'), closed: yesNo, enabled: yesNo, visible: yesNo, source: oneOf('drawn', 'tracked', 'generated', 'imported'),
      }),
    }])),
    pathOrder: inOrder(value.pathOrder, rawPaths.map(([id]) => id)).map(paths.idOf),
    mechanisms: mechanisms.map(raw => {
      const id = machines.idOf(String(raw.id))!;
      return {
        id, driverGroupId: 'driver-1',
        ...only(raw, {
          type: type => type, visible: yesNo, enabled: yesNo, color, assemblyMode: oneOf('open', 'crossed'), source: oneOf('manual', 'foundry', 'optimized', 'imported'),
          ...numbers('anchorX', 'anchorY', 'groundAngle', 'groundLength', 'crankLength', 'couplerLength', 'outputLinkLength', 'rockerLength', 'sliderOffset', 'couplerPointDist',
            'couplerPointAngle', 'speed1', 'speed2', 'gearRatio', 'driverPhaseOffset', 'rodLength', 'phase', 'outputGearRadius'),
          gearTrainRadii: list(number), camProfileSamples: list(number), transform: place, sceneAnchor: point, showOutputGear: yesNo, targetPathId: paths.idOf, ...target, generatedPath: list(point),
          fabricationMetadata: metadata => only(metadata, {
            boardCoordinate: at => typeof at === 'string' && /^[A-Z]{1,2}\d{1,2}$/.test(at) ? at : undefined, gridPitchMm: number, sceneAnchor: point, targetPathId: paths.idOf, pathFit: fit,
          }),
        }),
        ...(Array.isArray(raw.outputs) ? {
          outputs: outputsOf(raw).map((output, index) => ({
            id: `${id}:output-${index + 1}`, ...only(output, { portId: port, pathId: paths.idOf, ...target, outputTraceId: port, phaseOffset: number, direction: oneOf(1, -1), enabled: yesNo, fit }),
          })),
        } : {}),
      };
    }),
    settings: {
      physicalKit: {
        ...only(physicalKit, {
          profileKey: board, ...numbers('gridPitchMm', 'sheetWidthMm', 'sheetHeightMm', 'boardCells', 'holeDiameterMm', 'stripWidthMm'), buildKit,
        }),
      },
    },
  };
};

/** Under which mechanism the gallery lists it: the one that it has most of, the first one if they are as many. */
export const mechanismOfWork = ({ mechanisms }: Pick<ProjectState, 'mechanisms'>): GalleryMechanism => {
  const count = ({ type }: MechanismConfig) => mechanisms.filter(other => other.type === type).length;
  return mechanisms.reduce((most, next) => count(next) > count(most) ? next : most).type as GalleryMechanism;
};

/** A first title: the guide's character, or what moves. The student chooses another one. */
const GUIDE_TITLES: Partial<Record<string, GalleryTitle>> = {
  'flying-bird': { who: 'Bird', does: 'flaps' }, 'stepping-tiger': { who: 'Tiger', does: 'takes a step' }, 'elephant-trunk': { who: 'Elephant', does: 'says hello' },
};
export const suggestedTitle = ({ metadata, partOrder, paths }: Pick<ProjectState, 'metadata' | 'partOrder' | 'paths'>): GalleryTitle => {
  const moved = Object.values(paths).map(({ targetAnchorJointId }) => targetAnchorJointId ?? '').join(' ');
  return GUIDE_TITLES[metadata.classroomLessonId ?? '']
    ?? { who: partOrder.length ? 'Someone' : 'Machine', does: /hand|elbow/.test(moved) ? 'waves' : /foot|knee/.test(moved) ? 'walks' : 'moves' };
};
