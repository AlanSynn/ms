import type { PhysicalKitSettings } from '../types';
import { parseKitDefinition, type KitDefinition } from './kitDefinition';
import { isStripWidthMm } from './kitStrips';

/**
 * Kits saved on this device (docs/kit-pilot.md): the teacher's own kits, in
 * browser storage beside other device settings and outside ProjectState and
 * undo. A project keeps its own copy of its kit. When this device holds a newer
 * revision of that kit, Options offers it; nothing changes a project by itself.
 * Every stored kit is read through parseKitDefinition; anything else is left out of
 * the list but kept in storage, so a newer MotionCraft's kits survive this one's saves.
 */

export const KIT_LIBRARY_KEY = 'motionsmith.kits.v1';
/** The strip widths that a teacher measured, by kit id. Earlier versions leave out a kit with a field that they do not know, so the widths lie beside the list. */
export const KIT_LIBRARY_WIDTHS_KEY = 'motionsmith.kit-strip-widths.v1';
/** The most kits one device keeps; saving another drops the oldest saved. */
export const KIT_LIBRARY_LIMIT = 24;
/** Shown when browser storage refuses a kit: the project still keeps its own copy. */
export const KIT_LIBRARY_PROJECT_ONLY = 'Kit saved in this project only';

export type KitLibraryStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** A kit, and how wide its strips are where a teacher measured them. */
export type MeasuredKit = { kit: KitDefinition } & Pick<PhysicalKitSettings, 'stripWidthMm'>;

/** Every stored entry, readable or not, in the order saved. */
const storedEntries = (storage: KitLibraryStorage | undefined): unknown[] => {
    try {
        const parsed: unknown = JSON.parse(storage?.getItem(KIT_LIBRARY_KEY) ?? '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

const entryId = (entry: unknown) =>
    entry && typeof entry === 'object' && typeof (entry as { id?: unknown }).id === 'string' ? (entry as { id: string }).id : undefined;

const entryRevision = (entry: unknown) => {
    const revision = entry && typeof entry === 'object' ? (entry as { revision?: unknown }).revision : undefined;
    return typeof revision === 'number' && Number.isInteger(revision) ? revision : 0;
};

/** The saved kits, one per id at its highest revision, in the order they were saved. */
export const readDeviceKits = (storage: KitLibraryStorage | undefined): KitDefinition[] => {
    const byId = new Map<string, KitDefinition>();
    for (const item of storedEntries(storage)) {
        const result = parseKitDefinition(item);
        if (!result.ok) continue;
        const current = byId.get(result.kit.id);
        if (!current || current.revision < result.kit.revision) byId.set(result.kit.id, result.kit);
    }
    return [...byId.values()];
};

/** What is stored for each kit id, whether a strip can be that wide or not. */
const storedWidths = (storage: KitLibraryStorage | undefined): Record<string, unknown> => {
    try {
        const parsed: unknown = JSON.parse(storage?.getItem(KIT_LIBRARY_WIDTHS_KEY) ?? '{}');
        return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
    } catch {
        return {};
    }
};

/** The saved kits, each with the width of its strips. */
export const readMeasuredKits = (storage: KitLibraryStorage | undefined): MeasuredKit[] => {
    const widths = storedWidths(storage);
    return readDeviceKits(storage).map(kit => {
        const stripWidthMm = widths[kit.id];
        return isStripWidthMm(stripWidthMm, kit.holes.pitchMm) ? { kit, stripWidthMm } : { kit };
    });
};

/**
 * Saves a kit in place of any saved kit with its id, reading storage again first: if another tab or
 * MotionCraft saved this id at the same or a later revision meanwhile, this kit goes in one revision
 * above it, so two edits never share a revision and storage never goes back to an older one. Entries
 * this app cannot read stay as they are. Returns the list and the kit as saved (use that kit), or a
 * status line when storage refuses. A kit without a width takes the one it had away.
 */
export const saveDeviceKit = (storage: KitLibraryStorage | undefined, kit: KitDefinition, stripWidthMm?: number):
    { ok: true; kits: MeasuredKit[]; kit: KitDefinition } | { ok: false; error: string } => {
    if (!storage) return { ok: false, error: KIT_LIBRARY_PROJECT_ONLY };
    const entries = storedEntries(storage);
    const stored = Math.max(0, ...entries.filter(entry => entryId(entry) === kit.id).map(entryRevision));
    const saved = stored >= kit.revision ? { ...kit, revision: stored + 1 } : kit;
    const next = [...entries.filter(entry => entryId(entry) !== kit.id), saved].slice(-KIT_LIBRARY_LIMIT);
    const widths = Object.entries({ ...storedWidths(storage), [kit.id]: stripWidthMm }).filter(([id]) => next.some(entry => entryId(entry) === id));
    try {
        storage.setItem(KIT_LIBRARY_WIDTHS_KEY, JSON.stringify(Object.fromEntries(widths)));
        storage.setItem(KIT_LIBRARY_KEY, JSON.stringify(next));
        return { ok: true, kits: readMeasuredKits(storage), kit: saved };
    } catch {
        return { ok: false, error: KIT_LIBRARY_PROJECT_ONLY };
    }
};

/** The revision a kit gets when saved again: one past the newest this device or the project has seen. */
export const nextKitRevision = (kits: readonly KitDefinition[], kit: Pick<KitDefinition, 'id' | 'revision'>) =>
    Math.max(kit.revision, ...kits.filter(item => item.id === kit.id).map(item => item.revision)) + 1;

/** The device's newer revision of a project's kit, matched by id and never by name. */
export const newerDeviceKit = (projectKit: KitDefinition | null | undefined, kits: readonly KitDefinition[]) =>
    projectKit ? kits.find(item => item.id === projectKit.id && item.revision > projectKit.revision) : undefined;

/** A fresh kit id from random bytes the caller draws, such as crypto.getRandomValues. */
export const newKitId = (bytes: Uint8Array) =>
    `kit-${[...bytes.slice(0, 6)].map(byte => byte.toString(16).padStart(2, '0')).join('')}`;
