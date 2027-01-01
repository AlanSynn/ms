// Class space protocol shared by the class Worker, the app runtime, and the
// teacher page. Pure data and validation: no DOM, Worker, or storage APIs.
// See docs/class-space.md.
import type { ClassGalleryWork } from './galleryProtocol';

/** Every API request except the OAuth redirects carries this header (CSRF guard). */
export const CLASS_API_HEADER = 'X-MotionCraft-Class';
/** 31 characters: no 0, O, 1, I, or L. */
export const CLASS_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CLASS_CODE_LENGTH = 8;

const MIB = 1024 * 1024;
export const CLASS_LIMITS = Object.freeze({
  snapshotBytes: 12 * MIB,
  gzipSnapshotBytes: 4 * MIB,
  assetBytes: 8 * MIB,
  assetsPerVersion: 512,
  classesPerTeacher: 30,
  groupsPerClass: 40,
  projectsPerGroup: 12,
  projectBytes: 200 * MIB,
  classBytes: 1024 * MIB,
  classNameLength: 60,
  groupNameLength: 60,
  projectNameLength: 80,
  versionNameLength: 80,
  jsonBodyBytes: 64 * 1024,
  /** Versions and images one teacher's classes may save per UTC day: twice a full day of 40-group classes. */
  savesPerTeacherPerDay: 20_000,
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
export const CLASS_TIMES = Object.freeze({
  groupSessionMs: 12 * HOUR,
  rememberedGroupSessionMs: 90 * DAY,
  teacherSessionMs: 12 * HOUR,
  leaseMs: 5 * 60_000,
  shareMs: 14 * DAY,
  /** An expired or revoked share link's row is erased this long after it ended. */
  shareKeepMs: 7 * DAY,
  archiveGraceMs: 30 * DAY,
  versionKeepAllMs: 7 * DAY,
  versionThinWindowMs: 6 * HOUR,
  oauthStateMs: 10 * 60_000,
});
/** A class lives at most 13 calendar months after it was created. */
export const CLASS_LIFETIME_MONTHS = 13;
/** A teacher account with no classes is deleted this many calendar months after its last sign-in. */
export const TEACHER_IDLE_MONTHS = 13;
/**
 * The date of the teacher terms (`class/terms/`). The teacher page sends it with sign-in, and the Worker
 * records it; a page that still shows older terms is sent back to read the new ones.
 */
export const TEACHER_TERMS_VERSION = '2027-01-01';

export const DEVICE_KINDS = ['chromebook', 'ipad', 'android-tablet', 'phone', 'windows', 'mac', 'linux', 'other'] as const;
export type DeviceKind = typeof DEVICE_KINDS[number];
export const DEVICE_KIND_LABELS: Record<DeviceKind, string> = {
  chromebook: 'Chromebook', ipad: 'iPad', 'android-tablet': 'Android tablet', phone: 'phone',
  windows: 'Windows computer', mac: 'Mac', linux: 'Linux computer', other: 'another device',
};

export const VERSION_KINDS = ['auto', 'manual', 'fork', 'restored'] as const;
export type VersionKind = typeof VERSION_KINDS[number];
export type CommitKind = Exclude<VersionKind, 'restored'>;

export type ClassErrorCode =
  | 'bad_request' | 'unauthorized' | 'forbidden' | 'not_found' | 'conflict' | 'rate_limited'
  | 'too_large' | 'quota_exceeded' | 'code_not_found' | 'not_configured' | 'unavailable'
  | 'origin_denied' | 'gone' | 'missing_assets';
export type ClassErrorBody = { error: { code: ClassErrorCode; message: string; retryAfter?: number } };

export type GroupSessionInfo = {
  classId: string; className: string; groupId: string; groupName: string;
  shareOutside: boolean; expiresAt: number;
  /** Whether the class can put works in the gallery (shared/galleryProtocol.ts). */
  gallery: boolean;
};
/** `keeper`: this account looks after the gallery. */
export type TeacherInfo = { id: string; name: string; email: string; keeper?: true };
export type LeaseInfo = { deviceId: string; deviceKind: DeviceKind; until: number };
/** `restored`: the teacher made an earlier version the latest one again. */
export type HeadInfo = { versionId: string; savedAt: number; deviceKind: DeviceKind; restored?: true };
export type ProjectSummary = {
  id: string; name: string; rev: number; head: HeadInfo | null; lease: LeaseInfo | null;
  createdAt: number; updatedAt: number;
};
export type VersionSummary = {
  id: string; projectId: string; rev: number | null; parentId: string | null; kind: VersionKind;
  createdAt: number; deviceKind: DeviceKind; appVersion: string; snapshotId: string;
  snapshotBytes: number; gzipBytes: number; name: string | null; assetIds?: string[];
};
export type VersionCommitMeta = {
  baseRev: number; kind: CommitKind; snapshotId: string; snapshotBytes: number; assetIds: string[];
  parentVersionId: string | null; deviceId: string; deviceKind: DeviceKind; appVersion: string; name?: string;
  /** Saved for several computers: the version has everything that their room (liveProtocol.ts) did up to this number. */
  roomSeq?: number;
};

export type JoinRequest = { code: string; remember: boolean; deviceKind: DeviceKind };
export type JoinResponse = { group: GroupSessionInfo; projects: ProjectSummary[] };
export type SessionResponse = { group: GroupSessionInfo | null; teacher: TeacherInfo | null };
export type ProjectListResponse = { projects: ProjectSummary[] };
/**
 * `seen` starts a guide: the group's projects this device knows. A project of the same name that is not
 * among them was started by another device a moment ago, and comes back instead of a second one.
 */
export type ProjectCreateRequest = { name: string; seen?: string[] };
export type ProjectResponse = { project: ProjectSummary };
/** One project with its group's name: a group's projects share the guides' names with every other group's. */
export type ProjectReadResponse = ProjectResponse & { groupName: string };
export type MissingAssetsResponse = { missing: string[] };
export type CommitResponse = { version: VersionSummary; project: ProjectSummary };
export type ConflictBody = ClassErrorBody & { project: ProjectSummary };
export type VersionListResponse = { versions: VersionSummary[] };
export type VersionResponse = { version: VersionSummary };
export type LeaseRequest = { deviceId: string; deviceKind: DeviceKind; force: boolean };
export type LeaseResponse = { granted: boolean; lease: LeaseInfo | null };
export type ShareScope = 'class' | 'link';
export type ShareCreateResponse = { share: { token: string; expiresAt: number; scope: ShareScope } };
export type ShareInfo = {
  projectName: string; groupName: string; className: string; scope: ShareScope;
  expiresAt: number; version: VersionSummary;
};

export type ClassSummary = {
  id: string; name: string; createdAt: number; archivedAt: number | null; deleteAfter: number;
  shareOutside: boolean; groupCount: number;
  /** Whether its groups can put works in the gallery, and how many of theirs wait for the teacher. */
  gallery: boolean; galleryWaiting: number;
};
export type GroupDetail = {
  /** `code` is null when the card can no longer be read (after the Worker secret is rotated): issue a new card. */
  id: string; name: string; code: string | null; cardRound: number; createdAt: number;
  activeSessions: number; projects: ProjectSummary[];
};
/** A group as adding it or issuing a new card returns it: the new card is always readable. */
export type IssuedGroup = GroupDetail & { code: string };
export type ShareSummary = {
  id: string; projectId: string; projectName: string; groupName: string; versionId: string;
  scope: ShareScope; createdAt: number; expiresAt: number; revokedAt: number | null;
};
export type ClassDetailResponse = { class: ClassSummary; groups: GroupDetail[]; shares: ShareSummary[]; gallery: ClassGalleryWork[] };
export type ClassPatch = { name?: string; archived?: boolean; shareOutside?: boolean; gallery?: boolean };
export type RestoreRequest = { versionId: string; baseRev: number };

export class ClassInputError extends Error {
  constructor(readonly code: ClassErrorCode, message: string, readonly status = 400) { super(message); }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const SHARE_TOKEN = /^[A-Za-z0-9_-]{32}$/;
const APP_VERSION = /^[0-9A-Za-z.+-]{1,32}$/;
// Control characters, bidirectional overrides, and zero-width characters never belong in a name.
const UNSAFE_NAME = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/;

export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
export const isSha256 = (value: unknown): value is string => typeof value === 'string' && SHA256.test(value);
export const isShareToken = (value: unknown): value is string => typeof value === 'string' && SHARE_TOKEN.test(value);
export const isDeviceKind = (value: unknown): value is DeviceKind => DEVICE_KINDS.includes(value as DeviceKind);

/** Uppercases and drops spaces and hyphens; null unless eight alphabet characters remain. */
export const normalizeGroupCode = (input: unknown): string | null => {
  if (typeof input !== 'string' || input.length > 32) return null;
  const code = input.toUpperCase().replace(/[\s-]/g, '');
  if (code.length !== CLASS_CODE_LENGTH) return null;
  for (const character of code) if (!CLASS_CODE_ALPHABET.includes(character)) return null;
  return code;
};
export const formatGroupCode = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

/** Trims and collapses whitespace; null when empty, too long, or unsafe. */
export const cleanName = (input: unknown, maxLength: number): string | null => {
  if (typeof input !== 'string') return null;
  const name = input.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!name || name.length > maxLength || UNSAFE_NAME.test(name)) return null;
  return name;
};

/** The same time of day `months` calendar months later (negative counts back). */
export const addCalendarMonths = (time: number, months: number) => {
  const date = new Date(time);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.getTime();
};

/** The calendar date 13 months after creation, or 30 days after archiving if sooner. */
export const classDeleteAfter = (createdAt: number, archivedAt: number | null) => {
  const lifetime = addCalendarMonths(createdAt, CLASS_LIFETIME_MONTHS);
  return archivedAt === null ? lifetime : Math.min(lifetime, archivedAt + CLASS_TIMES.archiveGraceMs);
};

/** `/ms/app/` → `/ms/api/`; `/ms/class/` → `/ms/api/`; `/` → `/api/`. */
export const classApiBase = (pageBase: string) => {
  const base = pageBase.endsWith('/') ? pageBase : `${pageBase}/`;
  const site = base.replace(/(?:app|class)\/$/, '');
  return `${site}api/`;
};
const appUrl = (siteUrl: string) => `${siteUrl.endsWith('/') ? siteUrl : `${siteUrl}/`}app/`;

/** What a class link starts: an enabled guide and a question set, both by id. */
export type ClassStart = { lesson?: string; assessment?: string };
/**
 * A lesson link for every group has this in place of a code: the Group card dialog opens with an
 * empty code field. (`#join=` works too, but a site that carries links may drop an empty value.)
 */
export const ANY_CARD = 'card';
/** The address a group card's QR code holds; with a start, one lesson's link (docs/class-space.md, Lesson links). */
export const classJoinUrl = (siteUrl: string, code: string | null, start: ClassStart = {}) => {
  const query = new URLSearchParams();
  if (start.lesson) query.set('lesson', start.lesson);
  if (start.assessment) query.set('assessment', start.assessment);
  return `${appUrl(siteUrl)}${query.size ? `?${query}` : ''}#join=${code ?? ANY_CARD}`;
};
export const classShareUrl = (siteUrl: string, token: string) => `${appUrl(siteUrl)}#view=${token}`;
/** One saved version, for the signed-in teacher of its class. */
export const classVersionUrl = (siteUrl: string, projectId: string, versionId: string) =>
  `${appUrl(siteUrl)}#version=${projectId}.${versionId}`;

export type VersionRef = { projectId: string; versionId: string };
/** `code` is null when the link holds none, or one that cannot be a card's: the dialog asks for it. */
export type ClassLinkTarget = { kind: 'join'; code: string | null } | { kind: 'view'; token: string } | ({ kind: 'version' } & VersionRef);

/** Reads `#join=<code>`, `#view=<token>`, or `#version=<project>.<version>` from a location hash. */
export const classLinkFromHash = (hash: string): ClassLinkTarget | null => {
  const match = /^#(join|view|version)=([^&]*)$/.exec(hash);
  if (!match) return null;
  let value: string | null = match[2];
  try { value = decodeURIComponent(value); } catch { value = null; }
  if (match[1] === 'join') return { kind: 'join', code: normalizeGroupCode(value) };
  if (match[1] === 'view') return isShareToken(value) ? { kind: 'view', token: value } : null;
  const [projectId, versionId, ...rest] = (value ?? '').split('.');
  return isUuid(projectId) && isUuid(versionId) && !rest.length ? { kind: 'version', projectId, versionId } : null;
};

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const onlyKeys = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).every(key => keys.includes(key));
const bad = (message: string) => new ClassInputError('bad_request', message);

export const parseJoinRequest = (raw: unknown): JoinRequest => {
  if (!record(raw) || !onlyKeys(raw, ['code', 'remember', 'deviceKind'])) throw bad('Send a group code.');
  const code = normalizeGroupCode(raw.code);
  if (!code) throw new ClassInputError('code_not_found', 'Check the code on your group card.', 404);
  if (typeof raw.remember !== 'boolean' || !isDeviceKind(raw.deviceKind)) throw bad('Send a group code.');
  return { code, remember: raw.remember, deviceKind: raw.deviceKind };
};

export const parseNameRequest = (raw: unknown, maxLength: number, label: string): string => {
  if (!record(raw) || !onlyKeys(raw, ['name'])) throw bad(`Name the ${label}.`);
  const name = cleanName(raw.name, maxLength);
  if (!name) throw bad(`Name the ${label} in ${maxLength} characters or fewer.`);
  return name;
};

export const parseProjectCreate = (raw: unknown): ProjectCreateRequest => {
  if (!record(raw) || !onlyKeys(raw, ['name', 'seen'])) throw bad('Name the project.');
  const name = parseNameRequest({ name: raw.name }, CLASS_LIMITS.projectNameLength, 'project');
  if (raw.seen === undefined) return { name };
  if (!Array.isArray(raw.seen) || raw.seen.length > CLASS_LIMITS.projectsPerGroup * 4 || !raw.seen.every(isUuid)) throw bad('Send project ids.');
  return { name, seen: raw.seen as string[] };
};

export const parseAssetIds = (raw: unknown): string[] => {
  if (!record(raw) || !onlyKeys(raw, ['ids']) || !Array.isArray(raw.ids) || raw.ids.length > CLASS_LIMITS.assetsPerVersion ||
    !raw.ids.every(isSha256) || new Set(raw.ids).size !== raw.ids.length) throw bad('Send image hashes.');
  return raw.ids as string[];
};

export const parseVersionCommitMeta = (raw: unknown): VersionCommitMeta => {
  if (!record(raw) || !onlyKeys(raw, ['baseRev', 'kind', 'snapshotId', 'snapshotBytes', 'assetIds', 'parentVersionId', 'deviceId', 'deviceKind', 'appVersion', 'name', 'roomSeq'])) {
    throw bad('Invalid version.');
  }
  const { baseRev, kind, snapshotId, snapshotBytes, assetIds, parentVersionId, deviceId, deviceKind, appVersion } = raw;
  if (!Number.isSafeInteger(baseRev) || (baseRev as number) < 0 || !['auto', 'manual', 'fork'].includes(kind as string) ||
    !isSha256(snapshotId) || !Number.isSafeInteger(snapshotBytes) || (snapshotBytes as number) < 2 ||
    (snapshotBytes as number) > CLASS_LIMITS.snapshotBytes || !Array.isArray(assetIds) ||
    assetIds.length > CLASS_LIMITS.assetsPerVersion || !assetIds.every(isSha256) || new Set(assetIds).size !== assetIds.length ||
    !(parentVersionId === null || isUuid(parentVersionId)) || !isUuid(deviceId) || !isDeviceKind(deviceKind) ||
    typeof appVersion !== 'string' || !APP_VERSION.test(appVersion)) throw bad('Invalid version.');
  if (raw.roomSeq !== undefined && (!Number.isSafeInteger(raw.roomSeq) || (raw.roomSeq as number) < 0)) throw bad('Invalid version.');
  if (kind === 'fork' && parentVersionId === null) throw bad('A separate version needs the version it started from.');
  let name: string | undefined;
  if (raw.name !== undefined) {
    const cleaned = cleanName(raw.name, CLASS_LIMITS.versionNameLength);
    if (!cleaned || kind !== 'manual') throw bad('Invalid version name.');
    name = cleaned;
  }
  return {
    baseRev: baseRev as number, kind: kind as CommitKind, snapshotId, snapshotBytes: snapshotBytes as number,
    assetIds: (assetIds as string[]).slice().sort(), parentVersionId: parentVersionId as string | null,
    deviceId, deviceKind, appVersion, ...(name ? { name } : {}), ...(raw.roomSeq === undefined ? {} : { roomSeq: raw.roomSeq as number }),
  };
};

export const parseLeaseRequest = (raw: unknown): LeaseRequest => {
  if (!record(raw) || !onlyKeys(raw, ['deviceId', 'deviceKind', 'force']) || !isUuid(raw.deviceId) ||
    !isDeviceKind(raw.deviceKind) || typeof raw.force !== 'boolean') throw bad('Invalid editing notice.');
  return { deviceId: raw.deviceId, deviceKind: raw.deviceKind, force: raw.force };
};

export const parseLeaseRelease = (raw: unknown): string => {
  if (!record(raw) || !onlyKeys(raw, ['deviceId']) || !isUuid(raw.deviceId)) throw bad('Invalid editing notice.');
  return raw.deviceId;
};

export const parseVersionRef = (raw: unknown): string => {
  if (!record(raw) || !onlyKeys(raw, ['versionId']) || !isUuid(raw.versionId)) throw bad('Choose a version.');
  return raw.versionId;
};

export const parseRestoreRequest = (raw: unknown): RestoreRequest => {
  if (!record(raw) || !onlyKeys(raw, ['versionId', 'baseRev']) || !isUuid(raw.versionId) ||
    !Number.isSafeInteger(raw.baseRev) || (raw.baseRev as number) < 0) throw bad('Choose a version.');
  return { versionId: raw.versionId, baseRev: raw.baseRev as number };
};

export const parseClassPatch = (raw: unknown): ClassPatch => {
  if (!record(raw) || !onlyKeys(raw, ['name', 'archived', 'shareOutside', 'gallery']) || Object.keys(raw).length === 0) throw bad('Nothing to change.');
  const patch: ClassPatch = {};
  if (raw.name !== undefined) {
    const name = cleanName(raw.name, CLASS_LIMITS.classNameLength);
    if (!name) throw bad(`Name the class in ${CLASS_LIMITS.classNameLength} characters or fewer.`);
    patch.name = name;
  }
  if (raw.archived !== undefined) {
    if (typeof raw.archived !== 'boolean') throw bad('Invalid archive setting.');
    patch.archived = raw.archived;
  }
  if (raw.shareOutside !== undefined) {
    if (typeof raw.shareOutside !== 'boolean') throw bad('Invalid sharing setting.');
    patch.shareOutside = raw.shareOutside;
  }
  if (raw.gallery !== undefined) {
    if (typeof raw.gallery !== 'boolean') throw bad('Invalid gallery setting.');
    patch.gallery = raw.gallery;
  }
  return patch;
};
