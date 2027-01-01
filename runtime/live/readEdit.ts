import { AUTHORED_SETTINGS } from '../versions/versionPolicy';
import { migrateProjectSnapshot, normalizeMechanismSnapshot } from '../../utils/project';
import { projectWithReadKit } from '../../utils/projectKitReader';
import { validatePhysicalOutline } from '../../utils/shapeEditing';
import { thingsOf, type SharedEdit } from '../../utils/sharedEdits';

type Fields = Record<string, unknown>;
const ORDERS = ['part', 'object', 'path', 'mechanism', 'joint'];
const TAKEN_AWAY = /^(?:(?:part|object)(?:\.picture|\.drawing)?|path|mechanism|joint)\/|^(?:skeleton|timeline|package)$/;
const record = (value: unknown) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Fields;
const simple = (value: unknown) => Object.fromEntries(Object.entries(record(value)).filter(([, item]) => typeof item === 'string' || Number.isFinite(item)));

/** A file with only this thing in it, and with what the thing needs to be whole. */
const fileWith = (kind: string, id: string, value: Fields): Fields | undefined => {
  const map = kind.startsWith('part') ? 'parts' : 'sceneObjects';
  switch (kind) {
    case 'part': return { skeleton: { joints: { a: { id: value.anchorJointId } } }, parts: { [id]: { ...value, artwork: undefined } } };
    case 'object': return { sceneObjects: { [id]: { ...value, artwork: undefined } } };
    case 'part.picture': case 'object.picture': return { [map]: { [id]: { ...value, artwork: undefined } } };
    case 'part.drawing': case 'object.drawing': return { [map]: { [id]: { artwork: value.artwork, textureUrl: 'data:image/png;base64,' } } };
    case 'path': return { parts: { [String(value.partId)]: {} }, sceneObjects: { [String(value.sceneObjectId)]: {} }, paths: { [id]: value } };
    case 'joint': return typeof (value.parentId ?? '') === 'string' ? { skeleton: { joints: { a: { ...value, id } } } } : undefined;
    case 'about': return { metadata: value };
    case 'package': return { characterPackage: value };
    default: return undefined;
  }
};

/**
 * An edit from another computer, read as strictly as a file. An edit that no app writes is nothing, on every computer alike,
 * so nobody in a room can bring in the address of another site or a mechanism that the app cannot draw.
 */
export const readEdit = ({ key, value }: SharedEdit): SharedEdit | undefined => {
  const slash = key.indexOf('/');
  const kind = slash < 0 ? key : key.slice(0, slash);
  const id = slash < 0 ? '' : key.slice(slash + 1);
  if (id === '__proto__' || (slash >= 0 && !id)) return undefined;
  if (value === null) return TAKEN_AWAY.test(key) ? { key, value } : undefined;
  if (kind === 'order') return ORDERS.includes(id) && Array.isArray(value) ? { key, value: value.filter(item => typeof item === 'string') } : undefined;
  if (key === 'name') return typeof value === 'string' && value.trim() ? { key, value: value.slice(0, 160) } : undefined;
  if (key === 'skeleton') return { key, value: simple(value) };
  if (key === 'timeline') return { key, value: { ...simple(value), startOffsetByPathId: simple(record(value).startOffsetByPathId) } };
  try {
    if (kind === 'mechanism') return { key, value: normalizeMechanismSnapshot({ ...record(value), id }) };
    // A setting can be a number or a word.
    const file = kind === 'setting' && AUTHORED_SETTINGS.some(name => name === id) ? { settings: { [id]: value } } : fileWith(kind, id, record(value));
    if (!file) return undefined;
    const read = thingsOf(projectWithReadKit(migrateProjectSnapshot(file))).get(key);
    if (read === undefined) return undefined;
    // A file keeps 256 points of an outline without a drawing. Here the drawing is a thing of its own.
    const outline = record(value).contourSource === 'user' && /^(?:part|object)$/.test(kind) ? validatePhysicalOutline(record(value).contourPoints) : undefined;
    return { key, value: outline?.ok ? { ...record(read), contourPoints: outline.points } : read };
  } catch {
    return undefined;
  }
};
