import type {
  AppStage,
  BodyPartLayer,
  MechanismConfig,
  ProjectMotionPath,
  ProjectState,
} from "../types";
import { validateForFabricationWith, type CollisionCheck, type KitMechanismCheck } from "./fabricationValidationRules";
import { resolvedMechanismOutputBindings } from "./mechanismBindings";

export type WorkflowStatus = {
  stageLabel: string;
  blocker: string;
  nextAction: string;
};

// The strip prints "Fix" before the line itself, and a student never sees a mechanism's id.
const stripLine = (project: ProjectState, line: string | undefined) => {
  if (line === undefined) return undefined;
  const id = project.mechanisms.find((mechanism) => line.startsWith(`${mechanism.id}: `))?.id;
  const text = id === undefined ? line : line.slice(id.length + 2);
  return text.startsWith("Fix: ") ? text.slice(5) : text;
};

export const workflowStatusFor = (
  stage: AppStage,
  stageLabel: string,
  project: ProjectState,
  selectedTarget?: Pick<BodyPartLayer, "name" | "locked">,
  selectedPath?: ProjectMotionPath,
  foundryDraft?: Pick<MechanismConfig, "type" | "fabricationMetadata">,
  // Both load on demand (hooks/useFabricationChecks.ts). Until a kit project has its own, its Blueprint waits.
  kitCheck?: KitMechanismCheck,
  collisionCheck?: CollisionCheck,
): WorkflowStatus => {
  const enabledMechanisms = project.mechanisms.filter(
    (mechanism) => mechanism.visible && mechanism.enabled !== false,
  );
  let blocker = "OK";
  let nextAction = "Keep going";
  if (stage === "project") {
    nextAction = "Save or open";
  } else if (!project.partOrder.length && !project.sceneObjectOrder.some(id => project.sceneObjects[id])) {
    blocker = "No character";
    nextAction = "Load character";
  } else if (stage === "character") {
    // A loaded character's next step is the motion path, not another starter.
    nextAction = Object.values(project.paths).some((path) => path.points.length >= 3)
      ? "Open Path"
      : "Draw path";
  } else if (stage === "path") {
    blocker = selectedTarget?.locked
      ? `${selectedTarget.name} locked`
      : selectedPath && selectedPath.points.length >= 3
        ? "OK"
        : "Need 3 points";
    nextAction =
      selectedPath && selectedPath.points.length >= 3
        ? "Open Foundry"
        : "Draw path";
  } else if (stage === "foundry") {
    blocker =
      selectedPath && selectedPath.points.length >= 3 ? "OK" : "No path";
    // Follow the pane's primary: a four-bar draft fits first (the same check as the pane's
    // "Fit motion first." warning); a fitted or fit-free draft is ready to use.
    const fitStatus = foundryDraft?.fabricationMetadata?.pathFit?.status;
    const needsFit = !foundryDraft || (foundryDraft.type === "4bar" && fitStatus !== "fit" && fitStatus !== "closest");
    nextAction =
      selectedPath && selectedPath.points.length >= 3
        ? needsFit ? "Fit motion" : "Use mechanism"
        : "Draw path";
  } else if (stage === "design") {
    const bindingIssue = enabledMechanisms
      .map((mechanism) => {
        const bindings = resolvedMechanismOutputBindings(project, mechanism)
          .filter((binding) => binding.enabled !== false);
        if (!bindings.some((binding) => Boolean(project.paths[binding.pathId]))) {
          return "No path";
        }
        const hasTarget = bindings.some((binding) =>
          binding.targetSceneObjectId
            ? Boolean(project.sceneObjects[binding.targetSceneObjectId])
            : binding.targetPartId
              ? Boolean(project.parts[binding.targetPartId])
              : false,
        );
        return hasTarget ? undefined : "No target";
      })
      .find((issue) => issue !== undefined);
    if (!enabledMechanisms.length) {
      blocker = "No mechanism";
      nextAction = "Pick mechanism";
    } else if (bindingIssue) {
      blocker = bindingIssue;
      nextAction = bindingIssue === "No path" ? "Choose path" : "Choose target";
    } else {
      blocker = "OK";
      nextAction = "Tune motion";
    }
  } else if (stage === "blueprint") {
    const validation = validateForFabricationWith(project, kitCheck, collisionCheck);
    // A drawn motion with no mechanism prints pieces that cannot make that motion.
    const boundPathIds = new Set(
      enabledMechanisms.flatMap((mechanism) =>
        resolvedMechanismOutputBindings(project, mechanism).map((binding) => binding.pathId),
      ),
    );
    const hasUnboundPath = Object.keys(project.paths).some((pathId) => !boundPathIds.has(pathId));
    blocker = stripLine(project, validation.errors[0] ?? validation.warnings[0]) ?? (hasUnboundPath ? "No mechanism" : "OK");
    nextAction = validation.errors.length ? "Fix" : hasUnboundPath ? "Add mechanism" : "Download PDF";
  } else if (stage === "assembly") {
    const validation = validateForFabricationWith(project, kitCheck, collisionCheck);
    blocker = stripLine(project, validation.errors[0] ?? validation.warnings[0]) ?? "OK";
    nextAction = validation.errors.length ? "Fix blueprint" : "Build";
  } else if (stage === "options") {
    nextAction = "Tune settings";
  } else {
    nextAction = "Choose starter";
  }
  return { stageLabel, blocker, nextAction };
};
