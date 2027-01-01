import type { ProjectState } from "../types";
import { kitEnvelopeError } from "./kitEnvelope";
import { KIT_PILOT_ENABLED } from "./kitPilot";
import { APP_STATE_VERSION, KIT_PROJECT_SCHEMA_VERSION, BUILD_FIELDS_PROJECT_VERSION, TURNED_PART_PROJECT_VERSION } from "./projectFormat";
import { isMechanismHole } from "./mechanismHoles";
import {
  mechanismOutputBindings,
  mechanismWithOutputBindings,
} from "./mechanismBindings";

export { APP_STATE_VERSION, KIT_PROJECT_SCHEMA_VERSION, BUILD_FIELDS_PROJECT_VERSION };
export const PORTABLE_PROJECT_FORMAT = "motionsmith-project" as const;

export type StoredProjectVersion = typeof APP_STATE_VERSION | typeof KIT_PROJECT_SCHEMA_VERSION | typeof BUILD_FIELDS_PROJECT_VERSION | typeof TURNED_PART_PROJECT_VERSION;
/** A project as stored in a file, a browser autosave, a version or a class save. */
export type StoredProjectState = Omit<ProjectState, "version"> & { version: StoredProjectVersion };

export type PortableProjectDocument = {
  format: typeof PORTABLE_PROJECT_FORMAT;
  schemaVersion: StoredProjectVersion;
  savedAt: string;
  manifest: {
    projectId: string;
    projectName: string;
    revision: number;
    pathIds: string[];
    mechanismIds: string[];
  };
  integrity: {
    algorithm: "fnv1a32";
    contentFingerprint: string;
  };
  project: StoredProjectState;
};

export const projectForPersistence = ({
  lastExport: _lastExport,
  ...project
}: ProjectState): ProjectState => project;

const persistedMetadata = (metadata: ProjectState["metadata"]) => {
  const next = { ...metadata };
  if (typeof next.sourceImageName === "string") {
    next.sourceImageName = next.sourceImageName.slice(0, 240);
  } else {
    delete next.sourceImageName;
  }
  return next;
};

const versionedProject = (project: ProjectState) => ({
  ...projectForPersistence(project),
  metadata: persistedMetadata(project.metadata),
  parts: Object.fromEntries(
    Object.entries(project.parts).map(([id, part]) => [
      id,
      {
        ...part,
        maskUrl:
          typeof part.maskUrl === "string" && part.maskUrl.startsWith("data:image/")
            ? part.maskUrl
            : undefined,
      },
    ]),
  ),
  version: portableSchemaVersion(project),
  revision: project.revision ?? 0,
  paths: Object.fromEntries(
    Object.entries(project.paths).map(([id, path]) => [
      id,
      { ...path, smoothness: path.smoothness ?? 0 },
    ]),
  ),
  pathOrder: [
    ...(project.pathOrder ?? []).filter((id) => Boolean(project.paths[id])),
    ...Object.keys(project.paths).filter((id) => !(project.pathOrder ?? []).includes(id)),
  ],
  mechanisms: project.mechanisms.map((mechanism) =>
    mechanismWithOutputBindings(
      { ...mechanism, outputs: mechanism.outputs ?? [] },
      mechanismOutputBindings(mechanism),
    ),
  ),
});

const fingerprintText = (value: string) => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
};

const serializedProjectContent = (project: ProjectState) =>
  JSON.stringify(versionedProject(project));

const contentFingerprints = new WeakMap<ProjectState, string>();

/** Reads every picture in the project. A project state never changes, so each one is read once. */
export const projectContentFingerprint = (project: ProjectState) => {
  const fingerprint = contentFingerprints.get(project) ?? fingerprintText(serializedProjectContent(project));
  contentFingerprints.set(project, fingerprint);
  return fingerprint;
};

const portableDocument = (project: ProjectState): PortableProjectDocument => {
  const persisted = versionedProject(project);
  return {
    format: PORTABLE_PROJECT_FORMAT,
    schemaVersion: portableSchemaVersion(persisted),
    savedAt: new Date().toISOString(),
    manifest: {
      projectId: persisted.metadata.id,
      projectName: persisted.metadata.name,
      revision: persisted.revision,
      pathIds: persisted.pathOrder ?? Object.keys(persisted.paths),
      mechanismIds: persisted.mechanisms.map((mechanism) => mechanism.id),
    },
    integrity: {
      algorithm: "fnv1a32",
      contentFingerprint: fingerprintText(JSON.stringify(persisted)),
    },
    project: persisted,
  };
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

const projectBuildKit = (project: unknown): unknown => {
  const settings = isRecord(project) && isRecord(project.settings) ? project.settings : {};
  return isRecord(settings.physicalKit) ? settings.physicalKit.buildKit : undefined;
};

/**
 * A project is stored everywhere (portable files, browser autosave, earlier versions, class saves) with the
 * version of the first app that reads all of it, so an earlier one refuses it instead of dropping the kit, the
 * length of a link, the second fastener of an object or the hole of a part. In memory every project is version 2.
 */
export const portableSchemaVersion = (project: unknown): StoredProjectVersion => {
  const mechanisms = isRecord(project) && Array.isArray(project.mechanisms) ? project.mechanisms.filter(isRecord) : [];
  const objects = isRecord(project) && isRecord(project.sceneObjects) ? Object.values(project.sceneObjects) : [];
  const holes = mechanisms.flatMap(({ outputs }) => Array.isArray(outputs) ? outputs : [])
    .flatMap((output) => isRecord(output) && typeof output.portId === "string" && isMechanismHole(output.portId) ? [output.portId] : []);
  if (holes.some((hole) => hole.startsWith("D"))) return TURNED_PART_PROJECT_VERSION;
  if (holes.length || mechanisms.some((item) => item.type === "gear_linkage" && item.outputLinkLength !== undefined)
    || objects.some((item) => isRecord(item) && item.fasteners !== undefined)) return BUILD_FIELDS_PROJECT_VERSION;
  return projectBuildKit(project) === undefined ? APP_STATE_VERSION : KIT_PROJECT_SCHEMA_VERSION;
};

/** Whether a stored project says a version that this app reads. */
export const isStoredProjectVersion = (version: unknown): version is StoredProjectVersion =>
  version === APP_STATE_VERSION || version === KIT_PROJECT_SCHEMA_VERSION || version === BUILD_FIELDS_PROJECT_VERSION || version === TURNED_PART_PROJECT_VERSION;

/** A file whose kit this app cannot build with is refused, never opened with the MotionCraft kit in its place. */
export const KIT_PROJECT_UNAVAILABLE = "This project builds with a kit, which this MotionCraft cannot open. The original project is unchanged.";
export const projectKitError = (error: string) => `This project's kit cannot be used. ${error}. The original project is unchanged.`;
/**
 * A build without kits refuses kit projects instead of printing the MotionCraft kit for its design.
 * This checks the kit's envelope only (kitEnvelope.ts), so the startup bundle holds no kit reader;
 * readers of files, versions and class saves also run the full reader (projectKitReader.projectWithReadKit).
 */
export const assertReadableProjectKit = (project: unknown, kitPilot = KIT_PILOT_ENABLED) => {
  const buildKit = projectBuildKit(project);
  if (buildKit === undefined) return;
  if (!kitPilot) throw new Error(KIT_PROJECT_UNAVAILABLE);
  const error = kitEnvelopeError(buildKit);
  if (error) throw new Error(projectKitError(error));
};

export const projectStateFromPortableDocument = (value: unknown): unknown => {
  if (!isRecord(value) || value.format === undefined) return value;
  if (value.format !== PORTABLE_PROJECT_FORMAT) {
    throw new Error("Unsupported project file format.");
  }
  if (!isStoredProjectVersion(value.schemaVersion) || !isRecord(value.project)) {
    throw new Error("This project was created by a newer MotionCraft version.");
  }
  const integrity = isRecord(value.integrity) ? value.integrity : {};
  const expected = integrity.contentFingerprint;
  const actual = fingerprintText(JSON.stringify(value.project));
  if (integrity.algorithm !== 'fnv1a32' || typeof expected !== "string" || expected !== actual) {
    throw new Error("Project file integrity check failed. The original project is unchanged.");
  }
  const manifest = isRecord(value.manifest) ? value.manifest : {};
  const metadata = isRecord(value.project.metadata) ? value.project.metadata : {};
  const paths = isRecord(value.project.paths) ? value.project.paths : {};
  const mechanisms = Array.isArray(value.project.mechanisms) ? value.project.mechanisms : [];
  if (manifest.projectId !== metadata.id || manifest.projectName !== metadata.name || manifest.revision !== value.project.revision ||
    JSON.stringify(manifest.pathIds) !== JSON.stringify(value.project.pathOrder ?? Object.keys(paths)) ||
    JSON.stringify(manifest.mechanismIds) !== JSON.stringify(mechanisms.map(item => isRecord(item) ? item.id : undefined))) {
    throw new Error('Project file manifest disagrees with its content.');
  }
  if (portableSchemaVersion(value.project) !== value.schemaVersion) {
    throw new Error('Project file version disagrees with its content.');
  }
  assertReadableProjectKit(value.project);
  return value.project;
};

const resumableProjectContent = (project: ProjectState) => {
  const persisted = versionedProject(project);
  return {
    version: persisted.version,
    revision: persisted.revision,
    metadata: persisted.metadata,
    parts: persisted.parts,
    partOrder: persisted.partOrder,
    sceneObjects: persisted.sceneObjects,
    sceneObjectOrder: persisted.sceneObjectOrder,
    skeleton: persisted.skeleton,
    paths: persisted.paths,
    pathOrder: persisted.pathOrder,
    motionTimeline: persisted.motionTimeline,
    mechanisms: persisted.mechanisms,
    settings: persisted.settings,
    selectedPartId: persisted.selectedPartId,
    selectedPathId: persisted.selectedPathId,
    selectedMechanismId: persisted.selectedMechanismId,
    selectedSceneObjectId: persisted.selectedSceneObjectId,
    characterPackage: persisted.characterPackage,
    lastFoundryExport: persisted.lastFoundryExport,
  };
};

const firstDifferentPath = (
  before: unknown,
  after: unknown,
  path = "project",
): string | undefined => {
  if (Object.is(before, after)) return undefined;
  if (
    before === null ||
    after === null ||
    typeof before !== "object" ||
    typeof after !== "object" ||
    Array.isArray(before) !== Array.isArray(after)
  ) {
    return path;
  }
  const beforeRecord = before as Record<string, unknown>;
  const afterRecord = after as Record<string, unknown>;
  for (const key of new Set([
    ...Object.keys(beforeRecord),
    ...Object.keys(afterRecord),
  ])) {
    if (!(key in beforeRecord) || !(key in afterRecord)) return `${path}.${key}`;
    const difference = firstDifferentPath(
      beforeRecord[key],
      afterRecord[key],
      `${path}.${key}`,
    );
    if (difference) return difference;
  }
  return undefined;
};

const canonicalJsonValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonicalJsonValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, entry]) => [key, canonicalJsonValue(entry)]),
  );
};

const resumableProjectJson = (project: ProjectState) =>
  JSON.stringify(canonicalJsonValue(resumableProjectContent(project)));

export const assertProjectRoundTrip = (
  source: ProjectState,
  reopened: ProjectState,
) => {
  const before = resumableProjectJson(source);
  const after = resumableProjectJson(reopened);
  if (before !== after) {
    const field = firstDifferentPath(JSON.parse(before), JSON.parse(after));
    throw new Error(
      `Project save verification failed${field ? ` (${field} differs)` : ""}. No file was downloaded and the project is unchanged.`,
    );
  }
};

/** Human-readable portable project files. */
export const serializeProject = (project: ProjectState): string =>
  JSON.stringify(portableDocument(project), null, 2);

/** Compact browser autosave bytes; the persisted ProjectState shape is unchanged. */
export const serializeProjectCompact = (project: ProjectState): string =>
  JSON.stringify(versionedProject(project));
