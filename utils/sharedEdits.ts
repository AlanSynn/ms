import type { MechanismConfig, ProjectState, StandardJoint, StandardSkeleton } from '../types';
import { AUTHORED_SETTINGS } from '../runtime/versions/versionPolicy';
import { mechanismOutputBindings } from './mechanismBindings';
import { applyProjectAction, buildSkeleton, mechanismForBoard } from './project';

/**
 * A project as things that several computers can change at the same time: a piece, its picture, its drawing, a joint, a path,
 * a mechanism, an order or a setting. An edit is one of them as somebody left it, and `null` takes it away. The last one for
 * each thing counts. What somebody looks at, such as the selected piece, is their own and is no edit.
 */
export type SharedEdit = { key: string; value: unknown };
export type Things = ReadonlyMap<string, unknown>;

const MAPS = { part: 'parts', object: 'sceneObjects', path: 'paths' } as const;
const ORDERS = { part: 'partOrder', object: 'sceneObjectOrder', path: 'pathOrder' } as const;
type MapName = keyof typeof MAPS;
type Fields = Record<string, unknown>;
const MAP_NAMES = Object.keys(MAPS) as MapName[];
/** What is large in a piece or an object is a thing of its own, so that moving it does not send its picture again. */
const LARGE: Record<string, readonly string[]> = { picture: ['textureUrl', 'maskUrl', 'originalSvgPath', 'enhancedSvgPath'], drawing: ['artwork'] };
const ABOUT = ['id', 'sourceImageName', 'classroomLessonId', 'classroomLessonLabel', 'createdAt', 'normalizationScale', 'status'] as const;

/** The same content. A field that is `undefined` is one that is not there, as in a file. */
export const same = (a: unknown, b: unknown): boolean => {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const [left, right] = [a as Fields, b as Fields];
    return Object.keys(left).every(key => same(left[key], right[key])) && Object.keys(right).every(key => right[key] === undefined || left[key] !== undefined);
};

const pick = (from: Fields, fields: readonly string[]) => Object.fromEntries(fields.filter(field => from[field] !== undefined).map(field => [field, from[field]]));

/** A piece that did not change gives the same things again, so that comparing it costs nothing. */
const known = new WeakMap<object, [suffix: string, value: Fields][]>();
const split = (item: Fields) => {
    let things = known.get(item);
    if (!things) {
        const large = Object.entries(LARGE).map(([name, fields]): [string, Fields] => [`.${name}`, pick(item, fields)]);
        const small = Object.keys(item).filter(field => !Object.values(LARGE).some(fields => fields.includes(field)));
        things = [['', pick(item, small)], ...large.filter(([, value]) => Object.keys(value).length)];
        known.set(item, things);
    }
    return things;
};

export const thingsOf = (project: ProjectState): Map<string, unknown> => {
    const things = new Map<string, unknown>([['name', project.metadata.name], ['about', pick(project.metadata, ABOUT)]]);
    MAP_NAMES.forEach(name => {
        Object.entries(project[MAPS[name]]).forEach(([id, item]) => {
            if (name === 'path') things.set(`path/${id}`, item);
            else split(item as unknown as Fields).forEach(([suffix, value]) => things.set(`${name}${suffix}/${id}`, value));
        });
        things.set(`order/${name}`, project[ORDERS[name]] ?? Object.keys(project[MAPS[name]]));
    });
    project.mechanisms.forEach(mechanism => things.set(`mechanism/${mechanism.id}`, mechanism));
    things.set('order/mechanism', project.mechanisms.map(({ id }) => id));
    if (project.skeleton) {
        Object.values(project.skeleton.joints).forEach(joint => things.set(`joint/${joint.id}`, joint));
        things.set('order/joint', Object.keys(project.skeleton.joints));
        things.set('skeleton', project.skeleton.metadata);
    }
    AUTHORED_SETTINGS.forEach(key => things.set(`setting/${key}`, project.settings[key]));
    if (project.motionTimeline) things.set('timeline', project.motionTimeline);
    if (project.characterPackage) things.set('package', project.characterPackage);
    return things;
};

export const thingEdits = (before: Things, after: Things): SharedEdit[] => [
    ...[...after].filter(([key, value]) => !same(before.get(key), value)).map(([key, value]) => ({ key, value: value ?? null })),
    ...[...before.keys()].filter(key => before.get(key) !== undefined && !after.has(key)).map(key => ({ key, value: null }))
];

/** What somebody did between two states of a project. */
export const editsBetween = (before: ProjectState, after: ProjectState): SharedEdit[] =>
    before === after ? [] : thingEdits(thingsOf(before), thingsOf(after));

/** An order that names what is there, once. What it does not name comes last, so that every computer gets the same order. */
const inOrder = (order: readonly string[], there: Fields) => {
    const named = [...new Set(order)].filter(id => there[id]);
    return named.concat(Object.keys(there).filter(id => !named.includes(id)).sort());
};
const kept = <T,>(before: T, after: T) => same(before, after) ? before : after;

/** The project with these edits. What they do not name stays the same object, so nothing else is drawn again. */
export const withEdits = (project: ProjectState, edits: readonly SharedEdit[]): ProjectState => {
    if (!edits.length) return project;
    const next = { ...project };
    const maps: Record<string, Fields> = {};
    const mapOf = (name: string) => maps[name] ??= name === 'mechanism' ? Object.fromEntries(project.mechanisms.map(item => [item.id, item]))
        : { ...(name === 'joint' ? project.skeleton?.joints : project[MAPS[name as MapName]]) };
    const orders: Record<string, readonly string[]> = {};
    let skeletonMetadata = project.skeleton?.metadata;
    edits.forEach(({ key, value }) => {
        const slash = key.indexOf('/');
        const [kind, large] = (slash < 0 ? key : key.slice(0, slash)).split('.');
        const id = key.slice(slash + 1);
        if (kind in MAPS || kind === 'mechanism' || kind === 'joint') {
            const map = mapOf(kind);
            const before = map[id] as Fields | undefined;
            if (large) map[id] = { ...before, ...Object.fromEntries(LARGE[large].map(field => [field, (value as Fields | null)?.[field]])) };
            else if (value === null) delete map[id];
            else map[id] = kind in ORDERS && kind !== 'path' && before ? { ...pick(before, Object.values(LARGE).flat()), ...value as Fields } : value;
        } else if (kind === 'order') { mapOf(id); orders[id] = (value ?? []) as string[]; }
        else if (kind === 'skeleton') { mapOf('joint'); skeletonMetadata = value as StandardSkeleton['metadata']; }
        else if (kind === 'setting') next.settings = { ...next.settings, [id]: value ?? undefined };
        else if (kind === 'timeline') next.motionTimeline = (value ?? undefined) as ProjectState['motionTimeline'];
        else if (kind === 'package') next.characterPackage = (value ?? undefined) as ProjectState['characterPackage'];
        else if (kind === 'name') next.metadata = { ...next.metadata, name: value as string };
        else if (kind === 'about') next.metadata = { ...next.metadata, ...Object.fromEntries(ABOUT.map(field => [field, (value as Fields)[field]])) };
    });
    MAP_NAMES.filter(name => maps[name]).forEach(name => {
        // A picture without its piece is what is left of a piece that somebody took away.
        const map = Object.fromEntries(Object.entries(maps[name]).filter(([, item]) => name === 'path' || (item as Fields).transform));
        Object.assign(next, { [MAPS[name]]: map, [ORDERS[name]]: kept(project[ORDERS[name]], inOrder(orders[name] ?? project[ORDERS[name]] ?? Object.keys(project[MAPS[name]]), map)) });
    });
    if (maps.mechanism) next.mechanisms = inOrder(orders.mechanism ?? project.mechanisms.map(({ id }) => id), maps.mechanism).map(id => maps.mechanism[id] as MechanismConfig);
    if (maps.joint) {
        const ids = inOrder(orders.joint ?? Object.keys(project.skeleton?.joints ?? {}), maps.joint);
        next.skeleton = ids.length || skeletonMetadata ? { ...buildSkeleton(ids.map(id => maps.joint[id] as StandardJoint)), ...(skeletonMetadata && { metadata: skeletonMetadata }) } : null;
    }
    return next;
};

/** Two people can each hang one joint on the other. The first one of the circle then hangs on nothing. */
const withoutCircles = (skeleton: StandardSkeleton): StandardSkeleton => {
    const joints = { ...skeleton.joints };
    let cut = false;
    Object.keys(joints).forEach(id => {
        const passed = new Set<string>();
        let parent = joints[id].parentId;
        while (parent && joints[parent] && parent !== id && !passed.has(parent)) { passed.add(parent); parent = joints[parent].parentId; }
        if (parent === id) { joints[id] = { ...joints[id], parentId: null }; cut = true; }
    });
    return cut ? { ...buildSkeleton(Object.values(joints)), metadata: skeleton.metadata } : skeleton;
};

/**
 * Somebody takes a path away while somebody else has a mechanism follow it. What such edits leave loose is set right as it is
 * when one person does both, and the same on every computer. A path that was without its piece in the file stays.
 */
export const repaired = (project: ProjectState): ProjectState => {
    const skeleton = project.skeleton && withoutCircles(project.skeleton);
    const root = skeleton?.rootJointIds[0];
    const loose = root ? Object.values(project.parts).filter(({ anchorJointId }) => !skeleton.joints[anchorJointId]) : [];
    let next: ProjectState = {
        ...project, skeleton,
        parts: loose.length ? { ...project.parts, ...Object.fromEntries(loose.map(part => [part.id, { ...part, anchorJointId: root! }])) } : project.parts
    };
    Object.values(project.paths).forEach(({ partId, sceneObjectId, warnings }) => {
        if (warnings.some(warning => warning.startsWith('Missing '))) return;
        if (sceneObjectId) { if (!next.sceneObjects[sceneObjectId]) next = applyProjectAction(next, { type: 'delete_scene_object', objectId: sceneObjectId }); }
        else if (partId && !next.parts[partId]) next = applyProjectAction(next, { type: 'delete_part', partId });
    });
    project.mechanisms.forEach(mechanism => {
        const targets = [mechanism, ...mechanismOutputBindings(mechanism)];
        targets.forEach(({ targetPartId, targetSceneObjectId }) => {
            if (targetPartId && !next.parts[targetPartId]) next = applyProjectAction(next, { type: 'delete_part', partId: targetPartId });
            if (targetSceneObjectId && !next.sceneObjects[targetSceneObjectId]) next = applyProjectAction(next, { type: 'delete_scene_object', objectId: targetSceneObjectId });
        });
        mechanismOutputBindings(mechanism).forEach(({ pathId }) => {
            if (!next.paths[pathId]) next = applyProjectAction(next, { type: 'delete_path', pathId });
        });
    });
    // Somebody takes another board while somebody else moves a mechanism.
    const onBoard = next.mechanisms.map(mechanism => mechanismForBoard(mechanism, next.settings.physicalKit));
    if (onBoard.some((mechanism, index) => mechanism !== next.mechanisms[index])) next = { ...next, mechanisms: onBoard };
    const has = (map: Fields, id?: string) => id && map[id] ? id : undefined;
    return {
        ...next, revision: project.revision, metadata: project.metadata, lastExport: project.lastExport,
        selectedPartId: has(next.parts, project.selectedPartId), selectedSceneObjectId: has(next.sceneObjects, project.selectedSceneObjectId),
        selectedPathId: has(next.paths, project.selectedPathId),
        selectedMechanismId: next.mechanisms.some(({ id }) => id === project.selectedMechanismId) ? project.selectedMechanismId : undefined
    };
};
