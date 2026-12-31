import assert from "node:assert/strict";
import { Buffer } from "node:buffer";

import {
  PROJECT_IMPORT_LIMITS,
  validateProjectImportFile,
  validateProjectImportShape,
} from "../runtime/import/projectImportPolicy";
import {
  runProjectImportJob,
  type ProjectImportWorkerResponse,
} from "../runtime/import/projectImportJob";
import {
  PROJECT_RASTER_IMPORT_LIMITS,
  validateProjectRasterSources,
} from "../runtime/import/projectRasterImportPolicy";
import {
  createProjectImportWorkerClient,
  type ProjectImportFrameScheduler,
  type ProjectImportWorkerPort,
} from "../runtime/import/projectImportWorkerClient";
import { createSampleProject, serializeProject } from "../utils/project";
import { mechanismBoardPlacementErrors } from "../utils/fabrication";
import {
  AUTOSAVE_SNAPSHOT_MAX_BYTES,
  type AutosaveStorage,
} from "../utils/projectAutosaveFormat";
import { writeAutosaveSnapshot } from "../utils/projectAutosaveTransactions";
import { serializeProjectCompact } from "../utils/projectSerialization";
const pngBytes = (
  width: number,
  height: number,
  totalBytes = 25,
  marker = 0,
) => {
  const bytes = Buffer.alloc(Math.max(25, totalBytes));
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write("IHDR", 12, "ascii");
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  bytes[24] = marker;
  return bytes;
};

const pngHeaderDataUrl = (width: number, height: number, marker = 0) =>
  `data:image/png;base64,${pngBytes(width, height, 25, marker).toString("base64")}`;

assert.throws(
  () => validateProjectImportFile({
    name: "large.motionsmith.json",
    size: PROJECT_IMPORT_LIMITS.projectBytes + 1,
  }),
  /12 MB classroom limit/,
);
assert.throws(
  () => validateProjectImportShape({
    mechanisms: Array.from(
      { length: PROJECT_IMPORT_LIMITS.mechanisms + 1 },
      (_, index) => ({ id: `mechanism-${index}` }),
    ),
  }),
  /Mechanisms exceeds the classroom limit/,
);
assert.throws(
  () => validateProjectImportShape({ parts: [{ id: "arm" }] }),
  /Parts must be an object/,
  "an array cannot evade the part cardinality gate and expand during migration",
);
assert.throws(
  () => validateProjectImportShape({
    skeleton: { joints: Array.from({ length: 1_000 }, () => ({ id: "joint" })) },
  }),
  /Skeleton joints must be an object/,
  "an array cannot evade the joint cardinality gate and expand during migration",
);
assert.throws(
  () => validateProjectImportShape({ paths: [], mechanisms: {} }),
  /Paths must be an object/,
  "domain containers must match the ProjectState storage schema before migration",
);
assert.throws(
  () => validateProjectImportShape({
    parts: { arm: {} },
    partOrder: ["arm", "arm"],
  }),
  /Part order must contain unique text ids/,
);
assert.throws(
  () => validateProjectImportShape({
    paths: {
      hand: {
        points: Array.from(
          { length: PROJECT_IMPORT_LIMITS.pathPoints + 1 },
          () => ({ x: 0, y: 0 }),
        ),
      },
    },
  }),
  /Path points exceeds the classroom limit/,
);
for (const [field, label] of [
  ["warnings", "Mechanism warnings"],
  ["activeVisualPartIds", "Mechanism visual part ids"],
  ["gearTrainRadii", "Mechanism gear radii"],
  ["camProfileSamples", "Mechanism cam samples"],
] as const) {
  assert.throws(
    () => validateProjectImportShape({
      mechanisms: [{
        [field]: Array.from(
          { length: PROJECT_IMPORT_LIMITS.auxiliaryListEntries + 1 },
          () => 0,
        ),
      }],
    }),
    new RegExp(`${label} exceeds the classroom limit`),
    `${field} is bounded before migration maps and truncates it`,
  );
}
assert.throws(
  () => validateProjectImportShape({
    paths: {
      hand: {
        warnings: Array.from(
          { length: PROJECT_IMPORT_LIMITS.auxiliaryListEntries + 1 },
          () => "warning",
        ),
      },
    },
  }),
  /Path warnings exceeds the classroom limit/,
  "path warnings are bounded before migration maps and truncates them",
);
let deepMetadata: Record<string, unknown> = {};
const deepMetadataRoot = deepMetadata;
for (let depth = 0; depth <= PROJECT_IMPORT_LIMITS.metadataDepth; depth += 1) {
  deepMetadata.next = {};
  deepMetadata = deepMetadata.next as Record<string, unknown>;
}
assert.throws(
  () => validateProjectImportShape({ metadata: deepMetadataRoot }),
  /Project metadata exceeds the classroom depth limit/,
);
let fanoutReads = 0;
let adversarialFanout: unknown = {};
const fanoutDepth = Math.ceil(
  PROJECT_IMPORT_LIMITS.objectGraphContainers /
    PROJECT_IMPORT_LIMITS.objectGraphArrayEntries,
);
for (let depth = 0; depth < fanoutDepth; depth += 1) {
  const next: unknown[] = Array.from(
    { length: PROJECT_IMPORT_LIMITS.objectGraphArrayEntries },
    () => ({}),
  );
  next[next.length - 1] = adversarialFanout;
  adversarialFanout = new Proxy(next, {
    get(target, property, receiver) {
      if (typeof property === "string" && /^\d+$/.test(property)) {
        fanoutReads += 1;
      }
      return Reflect.get(target, property, receiver);
    },
  });
}
assert.throws(
  () => validateProjectImportShape({
    characterPackage: { partsInfo: adversarialFanout },
  }),
  /Project data containers exceeds the classroom limit/,
  "wide container graphs fail while children are discovered, before an oversized pending queue is built",
);
assert(
  fanoutReads <= PROJECT_IMPORT_LIMITS.objectGraphContainers,
  "object graph traversal stops reading a wide input at the container ceiling",
);
let primitiveArrayReads = 0;
const primitiveArray = new Proxy(
  new Array(PROJECT_IMPORT_LIMITS.objectGraphArrayEntries + 1),
  {
    get(target, property, receiver) {
      if (typeof property === "string" && /^\d+$/.test(property)) {
        primitiveArrayReads += 1;
        return 0;
      }
      return Reflect.get(target, property, receiver);
    },
  },
);
assert.throws(
  () => validateProjectImportShape({
    characterPackage: { partsInfo: { padding: primitiveArray } },
  }),
  /Project data array entries exceeds the classroom limit/,
  "large primitive arrays fail from length before every value is visited",
);
assert.equal(
  primitiveArrayReads,
  0,
  "oversized primitive arrays are rejected without scanning their entries",
);
let primitiveRecordReads = 0;
const primitiveRecordTarget: Record<string, number> = {};
for (
  let index = 0;
  index < PROJECT_IMPORT_LIMITS.objectGraphRecordEntries + 1;
  index += 1
) {
  primitiveRecordTarget[`value-${index}`] = index;
}
const primitiveRecord = new Proxy(primitiveRecordTarget, {
  get(target, property, receiver) {
    if (typeof property === "string" && property.startsWith("value-")) {
      primitiveRecordReads += 1;
    }
    return Reflect.get(target, property, receiver);
  },
});
assert.throws(
  () => validateProjectImportShape({
    characterPackage: { partsInfo: { padding: primitiveRecord } },
  }),
  /Project data record entries exceeds the classroom limit/,
  "large primitive records stop at the per-container entry ceiling",
);
assert.equal(
  primitiveRecordReads,
  PROJECT_IMPORT_LIMITS.objectGraphRecordEntries,
  "the entry beyond the record ceiling is rejected before its value is read",
);

const sample = createSampleProject();
const imported = await runProjectImportJob(new File([JSON.stringify(sample)], "sample.motionsmith.json", {
    type: "application/json",
  }));
assert.equal(imported.sourceName, "sample.motionsmith.json");
assert.equal(imported.project.partOrder.length, sample.partOrder.length);
assert.equal(imported.project.mechanisms.length, sample.mechanisms.length);

const offBoardImportSource = createSampleProject({ includeMechanism: true });
const offBoardImported = await runProjectImportJob(new File([JSON.stringify({
    ...offBoardImportSource,
    mechanisms: offBoardImportSource.mechanisms.map((mechanism) => ({
      ...mechanism,
      anchorX: 9_999,
      anchorY: 9_999,
    })),
  })], "off-board.motionsmith.json", { type: "application/json" }));
assert(
  offBoardImported.project.mechanisms.every((mechanism) =>
    mechanism.anchorX === 9_999 && mechanism.anchorY === 9_999
  ),
  "portable project import preserves authored mechanism placement without a hidden refit",
);
const reopenedBoardFit = await runProjectImportJob(new File(
    [JSON.stringify(offBoardImported.project)],
    "off-board-fitted.motionsmith.json",
    { type: "application/json" },
  ));
assert.deepEqual(
  reopenedBoardFit.project.mechanisms.map(({ anchorX, anchorY }) => ({
    anchorX,
    anchorY,
  })),
  offBoardImported.project.mechanisms.map(({ anchorX, anchorY }) => ({
    anchorX,
    anchorY,
  })),
  "authored mechanism placement is stable across project reopen",
);

const unplaceableImported = await runProjectImportJob(new File([JSON.stringify({
    ...offBoardImportSource,
    mechanisms: offBoardImportSource.mechanisms.map((mechanism) => ({
      ...mechanism,
      anchorX: 9_999,
      anchorY: 9_999,
      crankLength: 5_000,
      groundLength: 5_000,
      couplerLength: 5_000,
      rockerLength: 5_000,
      couplerPointDist: 5_000,
    })),
  })], "unplaceable.motionsmith.json", { type: "application/json" }));
assert(
  unplaceableImported.project.mechanisms.some((mechanism) =>
    mechanismBoardPlacementErrors(unplaceableImported.project, mechanism).length > 0
  ),
  "an unplaceable authored mechanism opens unchanged and remains a fabrication blocker",
);

const unknownFieldsImported = await runProjectImportJob(new File([JSON.stringify({
    ...sample,
    arbitraryTopLevelPayload: "must-not-survive",
    metadata: {
      ...sample.metadata,
      arbitraryMetadataPayload: "must-not-survive",
    },
  })], "canonical-shape.motionsmith.json", { type: "application/json" }));
assert.equal(
  "arbitraryTopLevelPayload" in unknownFieldsImported.project,
  false,
  "post-migration ProjectState has no arbitrary top-level spread",
);
assert.equal(
  "arbitraryMetadataPayload" in unknownFieldsImported.project.metadata,
  false,
  "post-migration metadata contains only declared ProjectState fields",
);

const remoteCharacterArtworkImported = await runProjectImportJob(new File([JSON.stringify({
    ...sample,
    characterPackage: {
      id: "remote-artwork",
      createdAt: new Date(0).toISOString(),
      sourceImageName: "remote.png",
      outputDir: "https://example.com/package",
      partsInfo: {},
      charCfg: {},
      sourceTextureUrl: "https://example.com/huge.png",
      maskUrl: "//example.com/huge-mask.png",
    },
  })], "remote-artwork.motionsmith.json", { type: "application/json" }));
assert.equal(
  remoteCharacterArtworkImported.project.characterPackage?.sourceTextureUrl,
  undefined,
  "portable projects cannot retain remotely fetched character artwork",
);
assert.equal(
  remoteCharacterArtworkImported.project.characterPackage?.maskUrl,
  undefined,
  "portable projects cannot retain remotely fetched character masks",
);

const oversizedMigratedProject = {
  ...sample,
  characterPackage: {
    id: "oversized-import",
    createdAt: new Date(0).toISOString(),
    sourceImageName: "oversized.png",
    outputDir: "portable",
    partsInfo: { padding: "x".repeat(7 * 1024 * 1024) },
    charCfg: {},
  },
};
const largePortableImport = await runProjectImportJob(new File(
      [JSON.stringify(oversizedMigratedProject)],
      "oversized-expanded.motionsmith.json",
      { type: "application/json" },
    ));
assert.equal(
  (largePortableImport.project.characterPackage?.partsInfo as { padding: string }).padding.length,
  7 * 1024 * 1024,
  "portable file validity is independent of browser backup capacity",
);
assert(
  Buffer.byteLength(serializeProjectCompact(sample)) < AUTOSAVE_SNAPSHOT_MAX_BYTES,
  "a canonical ordinary project remains below the persistence ceiling",
);

const sharedRasterUrl = pngHeaderDataUrl(2_000, 2_000);
assert.deepEqual(
  validateProjectRasterSources({
    parts: {
      first: { textureUrl: sharedRasterUrl, maskUrl: sharedRasterUrl },
      second: { textureUrl: sharedRasterUrl },
    },
    sceneObjects: {
      prop: { textureUrl: sharedRasterUrl },
    },
  }),
  { uniqueSourceCount: 1, totalSourcePixels: 4_000_000 },
  "one embedded source shared by parts, masks, and objects consumes the raster budget once",
);
assert.throws(
  () => validateProjectRasterSources({
    parts: {
      first: { textureUrl: pngHeaderDataUrl(2_000, 2_000, 1) },
      second: { textureUrl: pngHeaderDataUrl(2_000, 2_000, 2) },
      third: { textureUrl: pngHeaderDataUrl(1, 1, 3) },
    },
  }),
  /combined 8 megapixel classroom texture limit/,
  "distinct artwork cannot exceed the aggregate decoded-pixel budget",
);
assert.throws(
  () => validateProjectRasterSources({
    parts: { body: { textureUrl: pngHeaderDataUrl(8_192, 8_192) } },
  }),
  /2048 px or 4 megapixel classroom texture limit/,
  "a tiny compressed header cannot admit an 8192 by 8192 texture",
);
assert.throws(
  () => validateProjectRasterSources({
    parts: { body: { textureUrl: "data:image/png;base64,AAAA" } },
  }),
  /dimensions could not be read safely/,
  "unknown raster headers are rejected before browser image decode",
);
const photoWithLongPreface = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xea, 0x60]), Buffer.alloc(0xea60 - 2),
  Buffer.from([0xff, 0xc0, 0, 17, 8, 0, 120, 0, 90, 3, 1, 34, 0]),
]);
assert.deepEqual(
  validateProjectRasterSources({
    parts: { body: { textureUrl: `data:image/jpeg;base64,${photoWithLongPreface.toString("base64")}` } },
  }),
  { uniqueSourceCount: 1, totalSourcePixels: 120 * 90 },
  "a photo that says its size only after 60 KB about itself still opens",
);
assert.equal(PROJECT_RASTER_IMPORT_LIMITS.maxSourceEdge, 2_048);
assert.equal(PROJECT_RASTER_IMPORT_LIMITS.maxAggregateSourcePixels, 8_000_000);

// The largest pictures that an earlier version took in for a character: 3 MB in all.
const pictured = (width: number, height: number, bytes: number, marker: number) =>
  `data:image/png;base64,${pngBytes(width, height, bytes, marker).toString("base64")}`;
const largePictures = {
  ...sample,
  parts: {
    ...sample.parts,
    torso: { ...sample.parts.torso, textureUrl: pictured(1_600, 1_000, 2 * 1024 * 1024, 1) },
    head: { ...sample.parts.head, textureUrl: pictured(1_200, 1_000, 1024 * 1024, 2) },
  },
};
const largePicturesFile = serializeProject(largePictures);
assert(
  Buffer.byteLength(largePicturesFile) < PROJECT_IMPORT_LIMITS.projectBytes,
  "they leave room inside the portable project reopen limit",
);
const storedValues = new Map<string, string>();
const storage: AutosaveStorage = {
  getItem: (key) => storedValues.get(key) ?? null,
  setItem: (key, value) => storedValues.set(key, value),
  removeItem: (key) => storedValues.delete(key),
};
assert.equal(
  writeAutosaveSnapshot(largePictures, storage).status,
  "saved",
  "they fit the browser autosave contract",
);
const reopenedPictures = await runProjectImportJob(new File([largePicturesFile], "large-pictures.motionsmith.json"));
for (const id of ["torso", "head"] as const) {
  assert.equal(reopenedPictures.project.parts[id].textureUrl, largePictures.parts[id].textureUrl, "pictures survive portable Save and Open");
}

class FakeWorker implements ProjectImportWorkerPort {
  onmessage: ((event: MessageEvent<ProjectImportWorkerResponse>) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  posted: unknown[] = [];
  terminated = false;

  postMessage(message: unknown) {
    this.posted.push(message);
  }

  terminate() {
    this.terminated = true;
  }
}

const frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
const scheduler: ProjectImportFrameScheduler = {
  requestFrame(callback) {
    const id = nextFrame++;
    frames.set(id, callback);
    return id;
  },
  cancelFrame(handle) {
    frames.delete(handle);
  },
};
const flushFrame = () => {
  const entry = frames.entries().next().value as
    | [number, FrameRequestCallback]
    | undefined;
  if (!entry) throw new Error("Expected a scheduled import frame");
  frames.delete(entry[0]);
  entry[1](performance.now());
};

const workers: FakeWorker[] = [];
const client = createProjectImportWorkerClient(() => {
  const worker = new FakeWorker();
  workers.push(worker);
  return worker;
}, scheduler);
const completions: string[] = [];
const failures: string[] = [];
const callbacks = {
  complete: (result: Extract<ProjectImportWorkerResponse, { type: "result" }>) =>
    completions.push(result.sourceName),
  failed: (error: Error) => failures.push(error.message),
};

const firstGeneration = client.requestProject(
  new File(["{}"], "first.json"),
  callbacks,
);
assert.equal(workers.length, 0, "import worker waits for two paints");
flushFrame();
flushFrame();
assert.equal(workers.length, 1);
assert.equal(workers[0].posted.length, 1);
const staleHandler = workers[0].onmessage;

const secondGeneration = client.requestProject(
  new File(["{}"], "second.json"),
  callbacks,
);
assert.equal(workers[0].terminated, true, "new import terminates the superseded worker");
flushFrame();
flushFrame();
assert.equal(workers.length, 2);
staleHandler?.({
  data: {
    type: "result",
    generationId: firstGeneration,
    project: sample,
    sourceName: "stale.json",
  },
} as MessageEvent<ProjectImportWorkerResponse>);
assert.deepEqual(completions, [], "superseded results cannot reach app state");

workers[1].onmessage?.({
  data: {
    type: "result",
    generationId: secondGeneration,
    project: sample,
    sourceName: "second.json",
  },
} as MessageEvent<ProjectImportWorkerResponse>);
assert.deepEqual(completions, ["second.json"]);
assert.deepEqual(failures, []);
assert.equal(workers[1].terminated, true, "completed import releases its worker");

client.dispose();
console.log("project import worker and classroom limits ok");
