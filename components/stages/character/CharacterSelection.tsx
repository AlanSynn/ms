import { part } from "../../ui/part";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  AppStage,
  BodyPartLayer,
  Point,
  ProjectAction,
  ProjectState,
  SceneObject,
} from "../../../types";
import { type ClassroomLessonTemplate, uid } from "../../../utils/project";
import { createSceneObjectImageWorkerClient } from "../../../runtime/import/sceneObjectImageWorkerClient";
import { viewKeyFor } from "../../../utils/viewer3d";
import { DeferredThreePuppetPreview } from "../../DeferredThreePuppetPreview";
import {
  EditorStageFrame,
  StageLeftSummary,
  canvasPane,
  inspectorPane,
  workflowPane,
} from "../stageLayout";
import { CharacterImportControls } from "./CharacterImportControls";
import { CharacterLessonOwnership } from "./CharacterLessonOwnership";
import { ContextHelp } from "../../ui/ContextHelp";
import type { CharacterImportProgressStore } from "../../../runtime/import/characterImportProgressStore";
import type { AppCommandHandlerMap } from "../../../utils/appCommands";
import { createDrawableObject } from "../../../utils/artworkTargets";
import { motionPreviewForTarget } from "../../../utils/motion";
import { pulledLimb } from "../../../utils/motionChains";
import { cutObjects } from "../../../utils/objectOnMechanism";
import { Paintbrush } from "lucide-react";

const CharacterInspectorPlaceholder = ({
  name,
}: {
  name: string;
}) => (
  <section
    className="character-setup-panel"
    data-testid="character-setup-panel"
    aria-busy="true"
  >
    <div className="section-title">Part</div>
    <div className="mt-1 text-sm font-extrabold text-slate-800">{name}</div>
  </section>
);

const CharacterArtworkWorkspace = part(async () => (await import("./CharacterArtworkWorkspace")).CharacterArtworkWorkspace, {
  waiting: () => <div className="paint-workspace" aria-busy="true">Opening paint…</div>,
  close: ({ onClose }) => onClose,
});

const CharacterImportReviewBoundary = part(async () => (await import("./CharacterImportOverlays")).CharacterImportReviewBoundary, { appears: () => true });
const CharacterImportStatusDock = part(async () => (await import("./CharacterImportOverlays")).CharacterImportStatusDock, { appears: () => true });
const CharacterSetupPanel = part(async () => (await import("./CharacterSetupPanel")).CharacterSetupPanel,
  { waiting: ({ selectedEditablePart }) => <CharacterInspectorPlaceholder name={selectedEditablePart?.name ?? "No part"} /> });
const SceneObjectInspector = part(async () => (await import("./SceneObjectInspector")).SceneObjectInspector,
  { waiting: ({ object }) => <CharacterInspectorPlaceholder name={object.name} /> });
/** What this step shows as soon as it opens. */
export const preloadCharacterStage = () => Promise.all([CharacterSetupPanel, CharacterImportReviewBoundary, CharacterImportStatusDock].map((each) => each.preload()));

export const CharacterSelection = ({
  project,
  dispatch,
  characterImportProgress,
  onOpenGettingStarted,
  onAccept,
  onDiscard,
  onPackage,
  onImport,
  onEditCharacter: onEditCharacterCommand,
  onSaveSkeleton,
  activeClassroomLesson,
  resetLesson,
  goStage,
  commandHandlers,
  onPause,
}: {
  project: ProjectState;
  dispatch: (action: ProjectAction) => void;
  characterImportProgress: CharacterImportProgressStore;
  onOpenGettingStarted: () => void;
  onAccept: () => void;
  onDiscard: () => void;
  onPackage: (files: FileList | File[]) => void;
  onImport: (file: File) => void;
  onEditCharacter: () => void;
  onSaveSkeleton: () => void;
  activeClassroomLesson?: ClassroomLessonTemplate;
  resetLesson: () => void;
  goStage: (stage: AppStage) => void;
  commandHandlers: AppCommandHandlerMap;
  onPause: () => void;
}) => {
  const packageInputRef = useRef<HTMLInputElement>(null);
  const objectInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [toolsReady, setToolsReady] = useState(false);
  const [painting, setPainting] = useState(false);
  const [draftObject, setDraftObject] = useState<SceneObject>();
  // Edit rig opens the skeleton tools in the inspector instead of only switching stage.
  const [rigEditRequest, setRigEditRequest] = useState(0);
  const onEditCharacter = () => {
    setRigEditRequest((request) => request + 1);
    onEditCharacterCommand();
  };
  useEffect(() => { setPainting(false); setDraftObject(undefined); }, [project.metadata.id]);
  const objectImageClient = useMemo(
    () => createSceneObjectImageWorkerClient(),
    [],
  );
  const latestObjectImportProjectRef = useRef(project);
  latestObjectImportProjectRef.current = project;
  const pendingObjectImportProjectRef = useRef<ProjectState | undefined>(undefined);
  useEffect(() => () => {
    pendingObjectImportProjectRef.current = undefined;
    objectImageClient.dispose();
  }, [objectImageClient]);
  useEffect(() => {
    const source = pendingObjectImportProjectRef.current;
    if (!source || source === project) return;
    pendingObjectImportProjectRef.current = undefined;
    objectImageClient.cancel();
    if (source.metadata.id === project.metadata.id) dispatch({
      type: "set_processing",
      processing: { stage: "error", message: "Project changed. Import object again.", progress: 0 },
    });
  }, [project, dispatch, objectImageClient]);
  useEffect(() => {
    const host = window as typeof window & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (host.requestIdleCallback) {
      const handle = host.requestIdleCallback(
        () => setToolsReady(true),
        { timeout: 900 },
      );
      return () => host.cancelIdleCallback?.(handle);
    }
    const handle = window.setTimeout(() => setToolsReady(true), 250);
    return () => window.clearTimeout(handle);
  }, []);
  const partPanelProject = project;
  const partPanelDisabled = false;
  const editableParts = partPanelProject.partOrder
    .map((id) => partPanelProject.parts[id])
    .filter((part): part is BodyPartLayer => Boolean(part));
  const sceneObjects = project.sceneObjectOrder
    .map((id) => project.sceneObjects[id])
    .filter((object): object is SceneObject => Boolean(object));
  const selectedSceneObject = project.selectedSceneObjectId
    ? project.sceneObjects[project.selectedSceneObjectId]
    : undefined;
  const selectedEditablePart =
    (!partPanelDisabled && project.selectedPartId
      ? project.parts[project.selectedPartId]
      : undefined) ?? editableParts[0];
  const selectedPartId = selectedEditablePart?.id ?? "";
  const { pullableJointIds, pullJoint } = useMemo(() => {
    const limbs = new Map(Object.keys(project.skeleton?.joints ?? {}).flatMap((id) => {
      const limb = pulledLimb(project, id);
      return limb ? [[id, limb] as const] : [];
    }));
    return {
      pullableJointIds: new Set(limbs.keys()),
      pullJoint: (jointId: string, target: Point) => {
        const { partId, jointIds } = limbs.get(jointId)!;
        return motionPreviewForTarget(project, partId, jointId, target, undefined, { rootJointId: jointIds[0] });
      },
    };
  }, [project]);
  const cutObjectIds = new Set(cutObjects(project).map(({ id }) => id));
  const paintOwner = draftObject ?? selectedSceneObject ?? selectedEditablePart;
  const paintKind = draftObject || selectedSceneObject ? "object" : "part";
  const creativeOpen = painting && Boolean(paintOwner);
  const closePainting = () => { setPainting(false); setDraftObject(undefined); };
  const addSceneObject = (file: File) => {
    const source = project;
    pendingObjectImportProjectRef.current = source;
    const accept = () => {
      if (pendingObjectImportProjectRef.current !== source || latestObjectImportProjectRef.current !== source) return false;
      pendingObjectImportProjectRef.current = undefined;
      return true;
    };
    objectImageClient.request(file, uid("object"), {
      complete: ({ object }) => {
        if (!accept()) return;
        dispatch({ type: "upsert_scene_object", object });
        if (source.processing.stage === "error") dispatch({
          type: "set_processing",
          processing: { stage: "ready", message: "Object added", progress: 100 },
        });
      },
      failed: (error) => {
        if (!accept()) return;
        dispatch({
          type: "set_processing",
          processing: {
            stage: "error",
            message: error.message,
            progress: 0,
          },
        });
      },
    }, source);
  };
  return (
    <>
      <section
        className="character-stage animate-rise"
        data-testid="character-screen"
      >
        <EditorStageFrame
          stage="character"
          className="character-editor-frame"
          layout={{
            workflow: workflowPane(
              <StageLeftSummary
                project={project}
                title="Character"
                stage="character"
                goStage={goStage}
              >
                <div
                  className="compact-workflow-row"
                  data-testid="character-workflow-summary"
                >
                  {editableParts.length > 0 && <>
                    <span>{editableParts.length} parts</span>
                    <span>{Object.keys(project.skeleton?.joints ?? {}).length} joints</span>
                  </>}
                  <span>{sceneObjects.length} {sceneObjects.length === 1 ? "object" : "objects"}</span>
                </div>
                <CharacterLessonOwnership
                  activeClassroomLesson={activeClassroomLesson}
                  hasCharacter={editableParts.length > 0}
                  onEditCharacter={onEditCharacter}
                  onResetLesson={resetLesson}
                />
                {paintOwner && <button className="btn-primary w-full mt-4" data-testid="character-draw-paint"
                  data-feature-id="character.drawPaint" disabled={paintOwner.locked} data-feature-blocker={paintOwner.locked ? "Unlock the selected piece." : undefined}
                  onClick={() => { onPause(); setPainting(true); }}>
                  <Paintbrush size={16} /> Draw &amp; paint
                </button>}
                {(editableParts.length > 0 || !sceneObjects.length) && (
                  <section
                    className="character-part-list mt-4"
                    data-testid="character-part-list"
                    aria-label="Character body part list"
                  >
                    <div className="section-title flex items-center gap-2">
                      Body parts
                      <ContextHelp helpId="character.bodySides" />
                    </div>
                    <div className="mt-2 grid gap-2">
                      {editableParts.map((part) => {
                        const isActive = part.id === selectedPartId;
                        return (
                          <button
                            key={part.id}
                            type="button"
                            data-testid={`character-part-item-${part.id}`}
                            className={`character-part-list-item ${isActive ? "active" : ""}`}
                            disabled={partPanelDisabled || Boolean(draftObject)}
                            aria-pressed={isActive}
                            onClick={() =>
                              dispatch({ type: "select_part", partId: part.id })
                            }
                          >
                            <span
                              className="part-list-dot"
                              aria-hidden="true"
                              style={{ background: part.fillColor }}
                            />
                            <span className="min-w-0">
                              <strong>{part.name}</strong>
                            </span>
                            <span className="part-list-badges">
                              {/* Only unpainted parts are marked, so the list shows what is left to paint. */}
                              {!(part.textureUrl || part.artwork?.operations.length) && <b>plain</b>}
                              {part.locked && <b>lock</b>}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}
                <section
                  className="character-part-list mt-4"
                  data-testid="character-scene-object-list"
                  aria-label="Scene object list"
                >
                  <div className="section-title">Scene objects</div>
                  <div className="mt-2 grid gap-2">
                    {sceneObjects.length === 0 && (
                      <div className="rounded-2xl bg-slate-100 p-3 text-sm font-bold text-slate-500">
                        Props start here.
                      </div>
                    )}
                    {sceneObjects.map((object) => {
                      const isActive = object.id === project.selectedSceneObjectId;
                      return (
                        <button
                          key={object.id}
                          type="button"
                          data-testid={`scene-object-item-${object.id}`}
                          className={`character-part-list-item ${isActive ? "active" : ""}`}
                          disabled={partPanelDisabled || Boolean(draftObject)}
                          aria-pressed={isActive}
                          onClick={() =>
                            dispatch({
                              type: "select_scene_object",
                              objectId: object.id,
                            })
                          }
                        >
                          <span
                            className="part-list-dot"
                            aria-hidden="true"
                            style={{ background: object.fillColor }}
                          />
                          <span className="min-w-0">
                            <strong>{object.name}</strong>
                            <small>{cutObjectIds.has(object.id) ? "Cuttable prop" : "Scene decoration"}</small>
                          </span>
                          <span className="part-list-badges">
                            {!object.visible && <b>hide</b>}
                            {object.locked && <b>lock</b>}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
                <CharacterImportControls
                  packageInputRef={packageInputRef}
                  objectInputRef={objectInputRef}
                  importInputRef={importInputRef}
                  onOpenGettingStarted={onOpenGettingStarted}
                  onAddSceneObject={addSceneObject}
                  onDrawObject={() => { onPause(); setDraftObject(createDrawableObject(uid("object"))); setPainting(true); }}
                  sceneObjectDisabled={partPanelDisabled}
                  onPackage={onPackage}
                  onImport={onImport}
                />
                <details
                  className="advanced-panel mt-4"
                  data-testid="character-processing-panel"
                >
                  <summary>Tools</summary>
                  {partPanelDisabled && (
                    <p className="mt-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-800">
                      Choose new character.
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      className="btn-secondary"
                      aria-label="Edit rig"
                      disabled={partPanelDisabled}
                      onClick={onEditCharacter}
                    >
                      Edit rig
                    </button>
                    <button
                      className="btn-secondary"
                      disabled={partPanelDisabled}
                      onClick={onSaveSkeleton}
                    >
                      Save Skeleton
                    </button>
                  </div>
                </details>
              </StageLeftSummary>,
            ),
            canvas: canvasPane(
              <div
                className="character-preview-pane canvas-workspace"
                data-testid="character-preview-pane"
              >
                <div className="inset-0" style={{ position: "absolute", visibility: creativeOpen ? "hidden" : "visible" }} inert={creativeOpen}>
                <DeferredThreePuppetPreview
                  project={project}
                  skeleton={project.skeleton}
                  viewKey={viewKeyFor('character', project.metadata.id)}
                  viewControls={!creativeOpen}
                  inputMode="always"
                  testId="character-three-puppet"
                  pullableJointIds={pullableJointIds}
                  pullJoint={pullJoint}
                  onSelectPart={(partId) => dispatch({ type: "select_part", partId })}
                  onSelectSceneObject={(objectId) =>
                    dispatch({ type: "select_scene_object", objectId })
                  }
                  onMoveSceneObject={(objectId, place) => {
                    dispatch({ type: "select_scene_object", objectId });
                    dispatch({ type: "update_scene_object", objectId, updates: { transform: { ...project.sceneObjects[objectId].transform, ...place } } });
                  }}
                />
                </div>
                {creativeOpen && paintOwner && (
                  <CharacterArtworkWorkspace key={`${draftObject ? "draft" : paintKind}:${paintOwner.id}`} project={project}
                    sourceOwner={paintOwner} kind={paintKind} draft={Boolean(draftObject)} dispatch={dispatch}
                    commandHandlers={commandHandlers} onClose={closePainting} />
                )}
              </div>,
            ),
            inspector: inspectorPane(
              <div className="stage-pane-stack character-inspector">
                {creativeOpen ? <section className="character-setup-panel" aria-label="Painting selection">
                  <div className="section-title">{draftObject ? "Object draft" : "Selected piece"}</div>
                  <strong className="block mt-2">{paintOwner?.name}</strong>
                  <span className="block mt-2 text-xs text-slate-500">{paintKind === "part" ? "Character part" : "Flat object"}</span>
                </section> : toolsReady ? (
                  selectedSceneObject && !partPanelDisabled ? (
                    <SceneObjectInspector
                      project={project}
                      object={selectedSceneObject}
                      dispatch={dispatch}
                    />
                  ) : (
                    <CharacterSetupPanel
                      selectedEditablePart={selectedEditablePart}
                      partPanelProject={partPanelProject}
                      partPanelDisabled={partPanelDisabled}
                      project={project}
                      dispatch={dispatch}
                      rigEditRequest={rigEditRequest}
                    />
                  )
                ) : (
                  <CharacterInspectorPlaceholder
                    name={selectedSceneObject?.name ?? selectedEditablePart?.name ?? "No part"}
                  />
                )}
              </div>,
            ),
          }}
        />
      </section>
      {toolsReady && (
        <>
          <CharacterImportStatusDock
            project={project}
            progressStore={characterImportProgress}
          />
          <CharacterImportReviewBoundary
            progressStore={characterImportProgress}
            onAccept={onAccept}
            onDiscard={onDiscard}
          />
        </>
      )}
    </>
  );
};
