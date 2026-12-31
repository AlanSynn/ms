// Reads what arrives at the gallery's routes (workers/class/gallery.ts), and refuses everything else.
import { ClassInputError, isUuid } from '../../shared/classProtocol';
import {
  GALLERY_DOES, GALLERY_LIMITS, GALLERY_REPORTS, GALLERY_WHO, isGalleryMechanism, type GalleryKey, type GalleryMechanism, type GalleryOrder, type GalleryPut, type GalleryReport,
} from '../../shared/galleryProtocol';

const SECRET = /^[A-Za-z0-9_-]{43}$/;
const isKey = (value: Record<string, unknown>) => isUuid(value.id) && typeof value.secret === 'string' && SECRET.test(value.secret);
const record = (raw: unknown, keys: readonly string[]): Record<string, unknown> => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !Object.keys(raw).every(key => keys.includes(key))) throw new ClassInputError('bad_request', 'Reload the page, then try again.');
  return raw as Record<string, unknown>;
};
const refuse = (): never => { throw new ClassInputError('bad_request', 'Reload the page, then try again.'); };

export const parseGalleryPut = (raw: unknown): GalleryPut => {
  const put = record(raw, ['id', 'secret', 'who', 'does', 'projectId', 'picture', 'project']);
  if (!isKey(put) || !(put.projectId === undefined || isUuid(put.projectId))) refuse();
  if (!GALLERY_WHO.includes(put.who as string) || !GALLERY_DOES.includes(put.does as string)) throw new ClassInputError('bad_request', 'Choose the title from the two lists.');
  return put as GalleryPut;
};
export const parseGalleryReport = (raw: unknown): GalleryReport => {
  const { reason } = record(raw, ['reason']);
  return typeof reason === 'string' && Object.keys(GALLERY_REPORTS).includes(reason) ? reason as GalleryReport : refuse();
};
export const parseGalleryOwn = (raw: unknown): GalleryKey[] => {
  const { works } = record(raw, ['works']);
  return Array.isArray(works) && works.length <= GALLERY_LIMITS.own && works.every(work => isKey(record(work, ['id', 'secret']))) ? works as GalleryKey[] : refuse();
};
/** Without a secret the group, the teacher of the class or the keeper takes it down. */
export const parseGalleryTakeDown = (raw: unknown): string | undefined => {
  const { secret } = record(raw, ['secret']);
  return secret === undefined ? undefined : typeof secret === 'string' && SECRET.test(secret) ? secret : refuse();
};

/** Which works to list: the newest or the most copied, of every mechanism or of one, after the last one of the page before. */
export type GalleryQuery = { order: GalleryOrder; mechanism?: GalleryMechanism; after?: { copies: number; shownAt: number; id: string } };
export const parseGalleryQuery = (query: URLSearchParams): GalleryQuery => {
  const [order, mechanism, after] = [query.get('order') ?? 'new', query.get('mechanism'), query.get('after')];
  const place = after === null ? null : /^(\d{1,9})\.(\d{1,15})\.([0-9a-f-]{36})$/.exec(after);
  if (!['new', 'copied'].includes(order) || !(mechanism === null || isGalleryMechanism(mechanism)) || (after !== null && !(place && isUuid(place[3])))) refuse();
  return {
    order: order as GalleryOrder, ...(mechanism === null ? {} : { mechanism: mechanism as GalleryMechanism }),
    ...(place ? { after: { copies: Number(place[1]), shownAt: Number(place[2]), id: place[3] } } : {}),
  };
};
