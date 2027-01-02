// The startup bundle only needs each bundled update's stable ID and version to
// decide New and the automatic announcement. Titles, sentences, and screenshots
// stay in utils/releaseNotes.ts, which loads with the What's new panel.
// tests/student-support.test.ts keeps this index identical to that catalog.
/** `classSpace`: about something that only a build with the class space has. Any other build leaves the entry out. */
export type ReleaseNoteRef = { id: string; version: string; classSpace?: true };
const CLASS_SPACE = typeof __MOTIONCRAFT_CLASS_SPACE__ !== 'undefined' && __MOTIONCRAFT_CLASS_SPACE__;

export const RELEASE_NOTE_INDEX: readonly ReleaseNoteRef[] = [
  { id: 'cut-line-v1', version: '0.0.40' },
  { id: 'head-in-front-v1', version: '0.0.38' },
  { id: 'head-and-trunk-v1', version: '0.0.37' },
  { id: 'together-gallery-v1', version: '0.0.35', classSpace: true },
  { id: 'pick-a-person-v1', version: '0.0.34' },
  { id: 'builds-up-v1', version: '0.0.32' },
  { id: 'one-each-v1', version: '0.0.31' },
  { id: 'tiger-elephant-v1', version: '0.0.30' },
  { id: 'natural-folds-v1', version: '0.0.29' },
  { id: 'ready-guides-v1', version: '0.0.28' },
  { id: 'clear-view-v1', version: '0.0.27' },
  { id: 'gears-between-v1', version: '0.0.27' },
  { id: 'kit-shapes-v1', version: '0.0.26' },
  { id: 'output-hole-v1', version: '0.0.25' },
  { id: 'keep-working-v1', version: '0.0.23' },
  { id: 'lesson-start-v1', version: '0.0.22' },
  { id: 'colorful-canvas-v1', version: '0.0.20' },
  { id: 'motioncraft-v1', version: '0.0.19' },
  { id: 'classroom-motion-cues-v1', version: '0.0.17' },
  { id: 'paint-and-draw-v1', version: '0.0.16' },
  { id: 'release-history-v1', version: '0.0.15' },
  { id: 'classroom-return-v1', version: '0.0.15' },
  { id: 'student-support-v1', version: '0.0.15' },
];

const versionParts = (version: string) => {
  if (!/^[0-9]+[.][0-9]+[.][0-9]+$/.test(version)) return undefined;
  const parts = version.split('.').map(Number);
  return parts.every(Number.isSafeInteger) ? parts : undefined;
};

const compareVersions = (left: number[], right: number[]) =>
  left[0] - right[0] || left[1] - right[1] || left[2] - right[2];

/** Every entry released at or before `version`, newest first; same-version entries keep catalog order. */
export const releasesUpTo = <Entry extends { version: string; classSpace?: true }>(
  version: string,
  entries: readonly Entry[],
  classSpace: boolean = CLASS_SPACE,
): readonly Entry[] => {
  const current = versionParts(version);
  if (!current) return [];
  return entries
    .filter(entry => classSpace || !entry.classSpace)
    .map(entry => ({ entry, parts: versionParts(entry.version) }))
    .filter((item): item is { entry: Entry; parts: number[] } =>
      !!item.parts && compareVersions(item.parts, current) <= 0)
    .sort((left, right) => compareVersions(right.parts, left.parts))
    .map(({ entry }) => entry);
};
