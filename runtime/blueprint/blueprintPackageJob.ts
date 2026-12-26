import type { FabricationPackage, ProjectState } from "../../types";
import type { BuildPlanLaneV1 } from "../../utils/buildPlan";
import {
  createCharacterTemplateArtifact,
  createCustomPartsStlArtifact,
  createFabricationPackage,
} from "../../utils/fabrication";
import type { Job } from "../workerOrHere";
import { blueprintPackageWithoutSceneArtwork } from "./blueprintPackageTransfer";

export type BlueprintPackageWorkerRequest =
  | {
      type: "create-package";
      generationId: number;
      project: ProjectState;
      lane?: BuildPlanLaneV1;
      sourceProjectFingerprint: string;
    }
  | {
      type: "create-custom-parts-stl";
      generationId: number;
      project: ProjectState;
      sourceProjectFingerprint: string;
    }
  | {
      type: "create-character-template";
      generationId: number;
      project: ProjectState;
      sourceProjectFingerprint: string;
    };

export type BlueprintPackageWorkerResponse =
  | {
      type: "result";
      generationId: number;
      fabricationPackage: FabricationPackage;
    }
  | {
      type: "stl-result";
      generationId: number;
      customPartsStl: string;
    }
  | {
      type: "character-template-result";
      generationId: number;
      characterTemplatePdf: string;
      characterTemplateSvg: string;
      buildPlanSourceDigest: string;
      sourceProjectFingerprint: string;
    }
  | { type: "error"; generationId: number; message: string };

export const runBlueprintPackageJob = (
  project: ProjectState,
  options: { lane?: BuildPlanLaneV1; sourceProjectFingerprint?: string } = {},
) => createFabricationPackage(project, options);

export const runBlueprintCustomPartsStlJob = (project: ProjectState) =>
  createCustomPartsStlArtifact(project);

export const runBlueprintCharacterTemplateJob = (
  project: ProjectState,
  sourceProjectFingerprint?: string,
) => createCharacterTemplateArtifact(project, sourceProjectFingerprint);

/** Answers one request, in the worker or in the app itself (`runtime/workerOrHere.ts`). */
export const answerBlueprintPackage: Job<BlueprintPackageWorkerRequest, BlueprintPackageWorkerResponse> = (data, post) => {
  try {
    if (data.type === "create-character-template") {
      post({
        type: "character-template-result",
        generationId: data.generationId,
        ...runBlueprintCharacterTemplateJob(
          data.project,
          data.sourceProjectFingerprint,
        ),
      });
    } else if (data.type === "create-custom-parts-stl") {
      post({
        type: "stl-result",
        generationId: data.generationId,
        customPartsStl: runBlueprintCustomPartsStlJob(data.project),
      });
    } else {
      post({
        type: "result",
        generationId: data.generationId,
        fabricationPackage: blueprintPackageWithoutSceneArtwork(
          runBlueprintPackageJob(data.project, {
            lane: data.lane,
            sourceProjectFingerprint: data.sourceProjectFingerprint,
          }),
        ),
      });
    }
  } catch (error) {
    post({
      type: "error",
      generationId: data.generationId,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
