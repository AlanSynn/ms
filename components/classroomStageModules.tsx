import { useEffect } from "react";

import { somethingWaits, takeWaiting } from "../runtime/onDemand";
import { siteAnswers } from "../runtime/siteAnswers";
import { ANSWER_LASTS_MS, part } from "./ui/part";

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
/** While the site does not answer, nothing is loaded ahead, and it is asked again only this often. */
const NO_ANSWER_PAUSE_MS = 15_000;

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
    const host = window as typeof window & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    let active = true;
    let gateReleased = false;
    let readinessObserver: MutationObserver | undefined;
    let safeFallbackHandle: number | undefined;
    let idleHandle: number | undefined;
    let idleTimeoutHandle: number | undefined;
    const tasks: Array<(within?: number) => Promise<unknown>> = [
      () => preloadNextClassroomStage(mountedStage),
    ];
    if (mountedStage === "path") {
      // This is the renderer dependency of the same adjacent Foundry stage,
      // not a second stage-ahead preload.
      tasks.push(preloadThreeFoundryPreview);
    }
    const scheduleNext = () => {
      if (!active || (tasks.length === 0 && !somethingWaits())) return;
      const runOne = async () => {
        idleHandle = undefined;
        idleTimeoutHandle = undefined;
        const answers = await siteAnswers(ANSWER_LASTS_MS);
        if (!active) return;
        if (!answers) {
          idleTimeoutHandle = window.setTimeout(scheduleNext, NO_ANSWER_PAUSE_MS);
          return;
        }
        // After the next step, everything else a student can open, so a lost connection
        // or a new release during class changes nothing on this device.
        const task = tasks.shift() ?? takeWaiting();
        void task?.(ANSWER_LASTS_MS).catch(() => undefined).finally(scheduleNext);
      };
      if (host.requestIdleCallback) {
        idleHandle = host.requestIdleCallback(runOne, { timeout: 1_000 });
      } else {
        idleTimeoutHandle = window.setTimeout(runOne, 250);
      }
    };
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
      scheduleNext();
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
      if (idleHandle !== undefined) host.cancelIdleCallback?.(idleHandle);
      if (idleTimeoutHandle !== undefined) {
        window.clearTimeout(idleTimeoutHandle);
      }
    };
  }, [mountedStage, suspendStageContent]);
};

const AssemblyStage = part(async () => (await import("./stages/assembly/AssemblyGuide")).AssemblyGuide);
const BlueprintStage = part(async () => (await import("./stages/blueprint/BlueprintExport")).BlueprintExport);
const FoundryStage = part(async () => (await import("./stages/foundry/MechanismFoundry")).MechanismFoundry);
const DesignStage = part(async () => (await import("./stages/mechanism/MechanismDesign")).MechanismDesign);
const OptionsStage = part(async () => (await import("./stages/options/Options")).Options);
const PathStage = part(async () => (await import("./stages/path/PathEditor")).PathEditor);
export const ProjectStage = part(async () => (await import("./stages/project/ProjectStage")).ProjectStage);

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
