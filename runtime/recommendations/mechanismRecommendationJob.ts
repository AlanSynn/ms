import type { BodyPartLayer, ProjectState } from "../../types";
import {
  buildMechanismRecommendationSet,
  type MechanismRecommendation,
} from "../../utils/mechanismRecommendations";
import type { Job } from "../workerOrHere";

const RECOMMENDATION_JOB_VERSION = 1;
const FALLBACK_SEED = 0x6d2b79f5;

export type MechanismRecommendationJobInput = {
  project: ProjectState;
  selectedPartId?: string;
  selectedPathId?: string;
  requestFingerprint: string;
};

export type MechanismRecommendationWorkerRequest = {
  type: "build";
  generationId: number;
  input: MechanismRecommendationJobInput;
};

export type MechanismRecommendationWorkerResponse =
  | {
      type: "result";
      generationId: number;
      requestFingerprint: string;
      inputFingerprint: string;
      recommendations: MechanismRecommendation[];
      /** Only when the project's kit removed candidates. */
      kitNotice?: string;
    }
  | {
      type: "error";
      generationId: number;
      requestFingerprint: string;
      message: string;
    };

export {
  RECOMMENDATION_PROJECTION_SLICE_MS,
  recommendationProjectSnapshot,
  recommendationProjectSnapshotChunked,
  type RecommendationProjectionOptions,
} from "./recommendationProjectSnapshot";

const stableValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, item]) => item !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, stableValue(item)]),
    );
  }
  return value;
};

const fnv1a = (value: string) => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const recommendationFingerprint = (
  input: Pick<
    MechanismRecommendationJobInput,
    "project" | "selectedPartId" | "selectedPathId"
  >,
) => {
  const fingerprintSource = JSON.stringify(
    stableValue({
      version: RECOMMENDATION_JOB_VERSION,
      project: {
        parts: input.project.parts,
        partOrder: input.project.partOrder,
        sceneObjects: input.project.sceneObjects,
        sceneObjectOrder: input.project.sceneObjectOrder,
        skeleton: input.project.skeleton,
        paths: input.project.paths,
        mechanisms: input.project.mechanisms,
        settings: input.project.settings,
      },
      selectedPartId: input.selectedPartId,
      selectedPathId: input.selectedPathId,
    }),
  );
  const seed = fnv1a(fingerprintSource) || FALLBACK_SEED;
  return {
    inputFingerprint: `recommendation-v${RECOMMENDATION_JOB_VERSION}-${seed.toString(16).padStart(8, "0")}`,
    seed,
  };
};

let recommendationRequestSequence = 0;
const recommendationProjectRequestIds = new WeakMap<ProjectState, number>();

const projectRequestId = (project: ProjectState) => {
  const existing = recommendationProjectRequestIds.get(project);
  if (existing !== undefined) return existing;
  const next = ++recommendationRequestSequence;
  recommendationProjectRequestIds.set(project, next);
  return next;
};

export const createRecommendationRandom = (seed: number) => {
  let state = seed >>> 0 || FALLBACK_SEED;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
};

export const createMechanismRecommendationJobInput = (
  project: ProjectState,
  selectedPart?: BodyPartLayer,
  selectedPathId?: string,
): MechanismRecommendationJobInput => {
  return {
    project,
    selectedPartId: selectedPart?.id,
    selectedPathId,
    requestFingerprint: [
      "recommendation-request",
      projectRequestId(project),
      selectedPart?.id ?? "",
      selectedPathId ?? "",
    ].join(":"),
  };
};

export const runMechanismRecommendationJob = (
  input: MechanismRecommendationJobInput,
): { inputFingerprint: string; recommendations: MechanismRecommendation[]; kitNotice?: string } => {
  const { inputFingerprint, seed } = recommendationFingerprint(input);
  const selectedPart = input.selectedPartId
    ? input.project.parts[input.selectedPartId]
    : undefined;
  const selectedPath = input.selectedPathId
    ? input.project.paths[input.selectedPathId]
    : undefined;
  return {
    inputFingerprint,
    ...buildMechanismRecommendationSet(
      input.project,
      selectedPart,
      selectedPath,
      { random: createRecommendationRandom(seed) },
    ),
  };
};

/** Answers one request, in the worker or in the app itself (`runtime/workerOrHere.ts`). */
export const answerMechanismRecommendation: Job<MechanismRecommendationWorkerRequest, MechanismRecommendationWorkerResponse> = (data, post) => {
  try {
    const result = runMechanismRecommendationJob(data.input);
    post({
      type: "result",
      generationId: data.generationId,
      requestFingerprint: data.input.requestFingerprint,
      inputFingerprint: result.inputFingerprint,
      recommendations: result.recommendations,
      ...(result.kitNotice ? { kitNotice: result.kitNotice } : {}),
    });
  } catch (error) {
    post({
      type: "error",
      generationId: data.generationId,
      requestFingerprint: data.input.requestFingerprint,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
