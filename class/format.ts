// Words and dates on the teacher page. The page is English only, like the app.
import { DEVICE_KIND_LABELS, type DeviceKind, type VersionKind } from '../shared/classProtocol';
import { ClassApiError } from './teacherApi';

const LOCALE = 'en-US';

/** "Today, 10:42 AM"; "Dec 3, 10:42 AM"; the year only when it is not this year. */
export const formatTime = (at: number, now = Date.now()) => {
  const date = new Date(at);
  const today = new Date(now);
  const time = date.toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === today.toDateString()) return `Today, ${time}`;
  const sameYear = date.getFullYear() === today.getFullYear();
  return `${date.toLocaleDateString(LOCALE, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })}, ${time}`;
};

/** "January 18, 2028". */
export const formatDate = (at: number) => new Date(at).toLocaleDateString(LOCALE, { month: 'long', day: 'numeric', year: 'numeric' });

export const deviceLabel = (kind: DeviceKind) => DEVICE_KIND_LABELS[kind] ?? DEVICE_KIND_LABELS.other;

const VERSION_KIND_LABELS: Record<VersionKind, string> = {
  auto: 'Autosave',
  manual: 'Saved',
  fork: 'Separate version',
  restored: 'Restored',
};
/** Only a teacher restores, and the version names the device that it was first saved on. */
export const savedHow = (kind: VersionKind, device: DeviceKind) => kind === 'restored' ? 'Restored by a teacher' : `${VERSION_KIND_LABELS[kind]} on ${deviceLabel(device)}`;

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** The browser saves the cards as a file and opens nothing, so the page says where they are. */
export const cardsMade = (count: number, missing = 0) => `${plural(count, 'card')} ${count === 1 ? 'is' : 'are'} in Downloads. Open the file and print it.${
  missing ? ` ${plural(missing, 'group')} ${missing === 1 ? 'needs' : 'need'} a new card first.` : ''}`;

/**
 * The Worker writes its error messages for people, mostly for students in the app; the two that tell a
 * student their work is safe on this computer get a teacher's next step here instead.
 */
export const errorText = (error: unknown) => {
  if (error instanceof ClassApiError) {
    if (error.code === 'offline') return 'No connection. Check the network, then try again.';
    if (error.code === 'unavailable') return 'The class space is not answering. Try again in a minute.';
    return error.message;
  }
  return error instanceof Error && error.message ? error.message : 'Something went wrong. Try again.';
};

/** A Worker 404: the class, group, or project is gone or belongs to another teacher. */
export const isNotFound = (error: unknown) => error instanceof ClassApiError && error.status === 404;
