// Which group project each local project branch continues ("The class link" in
// docs/class-space.md). Kept in browser storage, outside ProjectState and undo
// history. A branch is the Earlier versions branch of one local project, so
// opening a file or a guide starts an unlinked branch. A link stays when the
// device leaves the group or joins another one: it says whose work this is, so
// no other group is offered it.
import { DEVICE_KINDS, isUuid, isSha256, type DeviceKind } from '../../shared/classProtocol';

export type ClassLink = {
  classId: string;
  groupId: string;
  projectId: string;
  projectName: string;
  /** The head revision this branch last saved or opened. */
  rev: number;
  versionId: string | null;
  snapshotId: string | null;
  /** Set while this branch has work the class has not received. */
  pendingSince: number | null;
  /** The revision of the project up to which others of the group have all of that work, because they were together (runtime/live/). */
  inRoom?: number;
  linkedAt: number;
};

type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export const CLASS_LINKS_KEY = 'motionsmith.classSpace.links';
export const CLASS_DEVICE_KEY = 'motionsmith.classSpace.device';
const MAX_LINKS = 40;

const validLink = (value: unknown): value is ClassLink => {
  if (!value || typeof value !== 'object') return false;
  const link = value as Record<string, unknown>;
  return isUuid(link.classId) && isUuid(link.groupId) && isUuid(link.projectId) && typeof link.projectName === 'string'
    && Number.isInteger(link.rev) && (link.rev as number) >= 0
    && (link.versionId === null || isUuid(link.versionId)) && (link.snapshotId === null || isSha256(link.snapshotId))
    && (link.pendingSince === null || Number.isFinite(link.pendingSince)) && Number.isFinite(link.linkedAt);
};

export const createLinkStore = (storage: KeyValueStorage | undefined) => {
  const read = (): Record<string, ClassLink> => {
    try {
      const raw = JSON.parse(storage?.getItem(CLASS_LINKS_KEY) ?? '{}') as Record<string, unknown>;
      return Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, ClassLink] => validLink(entry[1])));
    } catch {
      return {};
    }
  };
  const write = (links: Record<string, ClassLink>) => {
    // The newest links win when a browser has continued many projects.
    const kept = Object.entries(links).sort((a, b) => b[1].linkedAt - a[1].linkedAt).slice(0, MAX_LINKS);
    try {
      if (kept.length) storage?.setItem(CLASS_LINKS_KEY, JSON.stringify(Object.fromEntries(kept)));
      else storage?.removeItem(CLASS_LINKS_KEY);
    } catch {
      // Storage full or blocked: syncing still works for this page; the link is not remembered.
    }
  };
  return {
    get: (branchId: string | undefined) => (branchId ? read()[branchId] : undefined),
    set: (branchId: string, link: ClassLink) => write({ ...read(), [branchId]: link }),
    update: (branchId: string, patch: Partial<ClassLink>) => {
      const links = read();
      if (links[branchId]) write({ ...links, [branchId]: { ...links[branchId], ...patch } });
    },
    remove: (branchId: string) => {
      const links = read();
      delete links[branchId];
      write(links);
    },
  };
};

export type LinkStore = ReturnType<typeof createLinkStore>;

/** A random id for this browser's editing lease; it names no person. */
export const classDeviceId = (storage: KeyValueStorage | undefined, uuid: () => string) => {
  try {
    const existing = storage?.getItem(CLASS_DEVICE_KEY);
    if (isUuid(existing)) return existing;
    const created = uuid();
    storage?.setItem(CLASS_DEVICE_KEY, created);
    return created;
  } catch {
    return uuid();
  }
};

/** What kind of device this is, from the user agent; shown as "Saved on iPad". */
export const detectDeviceKind = (userAgent: string, maxTouchPoints = 0): DeviceKind => {
  const kind: DeviceKind = /CrOS/.test(userAgent) ? 'chromebook'
    : /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1) ? 'ipad'
      : /Android/.test(userAgent) ? (/Mobile/.test(userAgent) ? 'phone' : 'android-tablet')
        : /iPhone|iPod/.test(userAgent) ? 'phone'
          : /Windows/.test(userAgent) ? 'windows'
            : /Macintosh/.test(userAgent) ? 'mac'
              : /Linux/.test(userAgent) ? 'linux' : 'other';
  return DEVICE_KINDS.includes(kind) ? kind : 'other';
};
