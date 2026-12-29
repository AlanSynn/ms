import { useEffect } from "react";

import { loadQuietly } from "../runtime/onDemand";
import { part } from "./ui/part";

import type { AppStage } from "../types";
import { preloadThreeFoundryPreview } from "./stages/foundry/DeferredThreeFoundryPreview";

export type ClassroomStagePreloadReadiness =
  | "waiting"
  | "ready"
  | "safe-fallback";

export type ClassroomStageReadinessSignals = {
  rendererExpected: boolean;
  rendererStatus: string | null;
  authoritativeRendererReady: boolean;
  emptyStage: boolean;
  previewLoadFailed: boolean;
};

export const classifyClassroomStagePreloadReadiness = (
  signals: ClassroomStageReadinessSignals,
): ClassroomStagePreloadReadiness => {
  if (signals.emptyStage || !signals.rendererExpected) return "safe-fallback";
  if (signals.previewLoadFailed) return "safe-fallback";
  if (signals.rendererStatus === "unavailable") return "safe-fallback";
  if (
    signals.rendererStatus !== "webgl" ||
    !signals.authoritativeRendererReady
  ) {
    return "waiting";
  }
  return "ready";
};

export const mayStartAdjacentStagePreload = (
  readiness: ClassroomStagePreloadReadiness,
  safeFallbackDelayElapsed: boolean,
) => readiness === "ready" ||
  (readiness === "safe-fallback" && safeFallbackDelayElapsed);

const PUPPET_PREVIEW_BY_STAGE: Partial<Record<AppStage, string>> = {
  project: "project-three-puppet",
  character: "character-three-puppet",
  path: "path-three-puppet",
  blueprint: "blueprint-three-puppet",
};

const SAFE_FALLBACK_DELAY_MS = 1_000;

const readActiveStagePreloadReadiness = (
  stage: AppStage,
): ClassroomStagePreloadReadiness => {
  const stageRoot = document.querySelector<HTMLElement>(
    `[data-stage="${stage}"]`,
  );
  const emptySelector = stage === "design"
    ? '[data-testid="design-shared-foundry-empty"]'
    : stage === "assembly"
      ? '[data-testid="assembly-canvas-preview"] .blueprint-empty-state'
      : null;
  const emptyStage = emptySelector !== null && Boolean(
    stageRoot?.querySelector(emptySelector),
  );
  const previewLoadFailed = Boolean(
    stageRoot?.querySelector('[data-preview-load-state="failed"]'),
  );
  const puppetTestId = PUPPET_PREVIEW_BY_STAGE[stage];
  const preview = puppetTestId
    ? stageRoot?.querySelector<HTMLElement>(`[data-testid="${puppetTestId}"]`)
    : stageRoot?.querySelector<HTMLElement>('[data-testid="foundry-preview"]');
  return classifyClassroomStagePreloadReadiness({
    rendererExpected: stage !== "options" && stage !== "blueprint",
    rendererStatus: preview?.getAttribute("data-three-renderer-status") ?? null,
    authoritativeRendererReady: puppetTestId
      ? preview?.getAttribute("data-three-initial-scene-ready") === "true"
      : preview?.getAttribute("data-three-topology-ready") === "true",
    emptyStage,
    previewLoadFailed,
  });
};

export const useAdjacentClassroomStagePreload = (
  mountedStage: AppStage | null,
  suspendStageContent: boolean,
) => {
  useEffect(() => {
    if (
      suspendStageContent ||
      mountedStage === null ||
      mountedStage === "options"
    ) return;
    let active = true;
    let gateReleased = false;
    let readinessObserver: MutationObserver | undefined;
    let safeFallbackHandle: number | undefined;
    let stopLoading = () => {};
    const tasks = [() => preloadNextClassroomStage(mountedStage)];
    if (mountedStage === "path") {
      // This is the renderer dependency of the same adjacent Foundry stage,
      // not a second stage-ahead preload.
      tasks.push(preloadThreeFoundryPreview);
    }
    const releaseGate = (
      readiness: ClassroomStagePreloadReadiness,
      safeFallbackDelayElapsed: boolean,
    ) => {
      if (
        !active ||
        gateReleased ||
        !mayStartAdjacentStagePreload(readiness, safeFallbackDelayElapsed)
      ) return;
      gateReleased = true;
      readinessObserver?.disconnect();
      if (safeFallbackHandle !== undefined) {
        window.clearTimeout(safeFallbackHandle);
        safeFallbackHandle = undefined;
      }
      // After the next step, everything else a student can open, so a lost connection
      // or a new release during class changes nothing on this device.
      stopLoading = loadQuietly(tasks, true);
    };
    const evaluateReadiness = () => {
      if (!active || gateReleased) return;
      const readiness = readActiveStagePreloadReadiness(mountedStage);
      if (readiness === "ready") {
        releaseGate(readiness, false);
        return;
      }
      if (readiness === "safe-fallback") {
        safeFallbackHandle ??= window.setTimeout(() => {
          safeFallbackHandle = undefined;
          const current = readActiveStagePreloadReadiness(mountedStage);
          releaseGate(current, true);
        }, SAFE_FALLBACK_DELAY_MS);
        return;
      }
      if (safeFallbackHandle !== undefined) {
        window.clearTimeout(safeFallbackHandle);
        safeFallbackHandle = undefined;
      }
    };
    readinessObserver = new MutationObserver(evaluateReadiness);
    readinessObserver.observe(document.documentElement, {
      attributes: true,
      childList: true,
      subtree: true,
      attributeFilter: [
        "class",
        "data-stage",
        "data-testid",
        "data-preview-load-state",
        "data-three-initial-scene-ready",
        "data-three-renderer-status",
        "data-three-topology-ready",
      ],
    });
    evaluateReadiness();
    return () => {
      active = false;
      readinessObserver?.disconnect();
      if (safeFallbackHandle !== undefined) {
        window.clearTimeout(safeFallbackHandle);
      }
      stopLoading();
    };
  }, [mountedStage, suspendStageContent]);
};

export const StageTransitionFrame = () => (
  <div
    className="editor-stage-frame stage-transition-frame"
    data-testid="stage-transition-frame"
    aria-busy="true"
  >
    <aside className="stage-left-pane workspace" />
    <section className="stage-canvas-pane canvas-workspace" />
    <aside className="stage-right-inspector workspace" />
  </div>
);

const opening = { waiting: () => <StageTransitionFrame /> };
const AssemblyStage = part(async () => (await import("./stages/assembly/AssemblyGuide")).AssemblyGuide, opening);
const BlueprintStage = part(async () => (await import("./stages/blueprint/BlueprintExport")).BlueprintExport, opening);
const FoundryStage = part(async () => (await import("./stages/foundry/MechanismFoundry")).MechanismFoundry, opening);
const DesignStage = part(async () => (await import("./stages/mechanism/MechanismDesign")).MechanismDesign, opening);
const OptionsStage = part(async () => (await import("./stages/options/Options")).Options, opening);
const PathStage = part(async () => (await import("./stages/path/PathEditor")).PathEditor, opening);
export const ProjectStage = part(async () => (await import("./stages/project/ProjectStage")).ProjectStage, opening);

export const preloadNextClassroomStage = (stage: AppStage) => {
  switch (stage) {
    case "project":
      return Promise.resolve();
    case "character":
      return PathStage.preload();
    case "path":
      return FoundryStage.preload();
    case "foundry":
      return DesignStage.preload();
    case "design":
      return BlueprintStage.preload();
    case "blueprint":
      return AssemblyStage.preload();
    case "assembly":
      return OptionsStage.preload();
    case "options":
      return Promise.resolve();
  }
};

export const resolveAssemblyStage = () =>
  AssemblyStage;
export const resolveBlueprintStage = () =>
  BlueprintStage;
export const resolveFoundryStage = () =>
  FoundryStage;
export const resolveDesignStage = () =>
  DesignStage;
export const resolveOptionsStage = () => OptionsStage;
export const resolvePathStage = () => PathStage;
