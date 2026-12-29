import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import { Lightbulb, Plus } from "lucide-react";
import { DeferredClassroomExampleVideo } from "../../ui/DeferredClassroomExampleVideo";
import { StageLeftSummary } from "../stageLayout";
import type {
  AppStage,
  BodyPartLayer,
  MechanismConfig,
  MechanismType,
  ProjectAction,
  ProjectMotionPath,
  ProjectState,
} from "../../../types";
import { mechanismBindingWarnings } from "../../../utils/motion";
import {
  classroomAssessmentFor,
  classroomCueTitleFor,
  classroomUseExampleFor,
  formatClassroomAssessmentPrompt,
} from "../../../utils/classroomContent";
import {
  ENABLED_AUTHORABLE_MECHANISM_TYPES,
  MECHANISM_TEMPLATE_LIBRARY as MECHANISM_LIBRARY,
  isMechanismTypeEnabled,
  mechanismTemplateLabel,
} from "../../../utils/mechanismTemplates";
import { uid } from "../../../utils/project";
import { prepareMechanismTemplateChange } from "../../../utils/mechanismTemplateChange";
import { MechanismRecommendationSheet } from "../path/MechanismRecommendationSheet";
import {
  createMechanismRecommendationWorkerClient,
} from "../../../runtime/recommendations/mechanismRecommendationWorkerClient";
import { createMechanismFitJobInput } from "../../../runtime/fitting/mechanismFitJobInput";
import { createMechanismFitWorkerClient } from "../../../runtime/fitting/mechanismFitWorkerClient";
import { NO_CONNECTION } from "../../../runtime/siteAnswers";
import { designFamilyFitAuthorityChanged } from "../../../runtime/fitting/designFamilyFitAuthority";
import {
  mechanismOutputBindings,
} from "../../../utils/mechanismBindings";
import { TOO_LARGE_FOR_BOARD } from "../../../utils/pathTargets";

const DesignRecommendationControl = ({
  project,
  selectedPart,
  selectedPath,
  onApply,
}: {
  project: ProjectState;
  selectedPart?: BodyPartLayer;
  selectedPath?: ProjectMotionPath;
  onApply: (mechanism: MechanismConfig) => void;
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const workerClient = useMemo(
    () => createMechanismRecommendationWorkerClient(),
    [],
  );

  useEffect(() => () => workerClient.dispose(), [workerClient]);

  return (
    <>
      <button
        // One emphasized action per pane: Recommend leads until a mechanism exists, then Blueprint does.
        className={project.mechanisms.length ? "btn-secondary" : "btn-primary"}
        data-recommendation-worker="on-demand"
        onClick={() => setIsOpen(true)}
      >
        <Lightbulb size={16} /> Recommend
      </button>
      <MechanismRecommendationSheet
        isOpen={isOpen}
        project={project}
        selectedPart={selectedPart}
        selectedPath={selectedPath}
        onClose={() => {
          workerClient.cancel();
          setIsOpen(false);
        }}
        onApply={(mechanism) => {
          onApply(mechanism);
          setIsOpen(false);
        }}
        workerClient={workerClient}
      />
    </>
  );
};

type DesignWorkflowPanelProps = {
  project: ProjectState;
  selectedPart?: BodyPartLayer;
  selectedPath?: ProjectMotionPath;
  selectedMechanism?: MechanismConfig;
  showTrace: boolean;
  setShowTrace: (v: boolean) => void;
  onApplyRecommendation: (mechanism: MechanismConfig) => void;
  onBlueprint: () => void;
  goStage: (stage: AppStage) => void;
  dispatch: (action: ProjectAction) => void;
};

export const DesignWorkflowPanel = ({
  project,
  selectedPart,
  selectedPath,
  selectedMechanism,
  showTrace,
  setShowTrace,
  onApplyRecommendation,
  onBlueprint,
  goStage,
  dispatch,
}: DesignWorkflowPanelProps) => {
  const [activeFamilyFit, setActiveFamilyFit] = useState<MechanismType>();
  const [familyFitError, setFamilyFitError] = useState<string>();
  const familyFitClient = useMemo(() => createMechanismFitWorkerClient(), []);
  const latestProjectRef = useRef(project);
  latestProjectRef.current = project;
  const familyFitAuthorityProjectRef = useRef(project);
  useEffect(() => () => familyFitClient.dispose(), [familyFitClient]);
  useEffect(() => {
    const previousProject = familyFitAuthorityProjectRef.current;
    familyFitAuthorityProjectRef.current = project;
    if (!designFamilyFitAuthorityChanged(previousProject, project)) return;
    familyFitClient.cancel();
    setActiveFamilyFit(undefined);
  }, [familyFitClient, project]);
  const selectedLibrary = selectedMechanism
    ? MECHANISM_LIBRARY[selectedMechanism.type]
    : undefined;
  const selectedAssessment = selectedMechanism
    ? classroomAssessmentFor(
        selectedMechanism.type,
        project.settings.classroomAssessmentKey,
        "design",
      )
    : undefined;
  const selectedUseExample = selectedMechanism
    ? classroomUseExampleFor(selectedMechanism.type)
    : undefined;
  const bindingWarnings = mechanismBindingWarnings(project);
  const addLibraryMechanism = (type: MechanismType) => {
    if (!isMechanismTypeEnabled(type)) return;
    if (activeFamilyFit === type) {
      familyFitClient.cancel();
      setActiveFamilyFit(undefined);
      return;
    }
    const change = prepareMechanismTemplateChange(project, type, uid("mech"));
    if (!change.ok) {
      setFamilyFitError(change.reason);
      return;
    }
    setFamilyFitError(undefined);
    setActiveFamilyFit(type);
    familyFitClient.request(
      createMechanismFitJobInput(project, change.mechanism, "path", change.pathId),
      {
        complete: ({ mechanism }) => {
          setActiveFamilyFit(undefined);
          if (designFamilyFitAuthorityChanged(project, latestProjectRef.current)) return;
          startTransition(() =>
            dispatch({ type: "upsert_mechanism", mechanism }),
          );
        },
        failed: ({ message }) => {
          setActiveFamilyFit(undefined);
          setFamilyFitError([NO_CONNECTION, TOO_LARGE_FOR_BOARD].includes(message) ? message : "Fit failed. Try another template.");
        },
      },
    );
  };

  return (
    <div className="stage-pane-stack">
      <StageLeftSummary
        project={project}
        title="Design"
        stage="design"
        goStage={goStage}
      >
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={`btn-secondary ${showTrace ? "active" : ""}`}
            aria-pressed={showTrace}
            data-testid="design-toggle-trace"
            onClick={() => setShowTrace(!showTrace)}
          >
            Paths
          </button>
          <DesignRecommendationControl
            project={project}
            selectedPart={selectedPart}
            selectedPath={selectedPath}
            onApply={onApplyRecommendation}
          />
        </div>
        <h4 className="section-title mt-4">Mechanisms</h4>
        <select
          aria-label="Mechanism instance"
          data-feature-id="design.mechanism"
          className="field"
          value={selectedMechanism?.id ?? ""}
          onChange={(e) => {
            const mechanism = project.mechanisms.find(candidate => candidate.id === e.target.value);
            const binding = mechanism && mechanismOutputBindings(mechanism).find(candidate => candidate.enabled !== false);
            dispatch({
              type: "select_mechanism",
              mechanismId: e.target.value,
            });
            dispatch({ type: "select_path", pathId: binding?.pathId });
          }}
        >
          {project.mechanisms.map((m) => (
            <option key={m.id} value={m.id}>
              {mechanismTemplateLabel(m.type)}
              {mechanismOutputBindings(m).filter((binding) => binding.enabled !== false).length > 1
                ? ` · ${mechanismOutputBindings(m).filter((binding) => binding.enabled !== false).length} motions`
                : ""}
            </option>
          ))}
        </select>
        <div className="mt-3 flex flex-wrap gap-2">
          {ENABLED_AUTHORABLE_MECHANISM_TYPES.map((type) => (
            <button
              key={type}
              className="chip"
              title={mechanismTemplateLabel(type)}
              aria-busy={activeFamilyFit === type}
              data-testid={`design-add-${type}`}
              onClick={() => addLibraryMechanism(type)}
            >
              {activeFamilyFit === type
                ? "Cancel"
                : <><Plus size={14} aria-hidden="true" />{mechanismTemplateLabel(type)}</>}
            </button>
          ))}
        </div>
        {familyFitError && <div className="warning" role="status">{familyFitError}</div>}
        {/* The next step sits above the supporting cards so it stays on a 1366x768 screen. */}
        {Object.entries(bindingWarnings).map(([id, warnings]) =>
          warnings.length ? (
            <div className="warning" key={id}>
              {warnings.join("; ")}
            </div>
          ) : null,
        )}
        <button className={`${project.mechanisms.length ? "btn-primary" : "btn-secondary"} w-full`} onClick={onBlueprint}>
          Blueprint
        </button>
        {selectedLibrary && (
          <div
            className="design-template-line"
            data-testid="design-mechanism-library"
          >
            <span>Template</span>
            <strong>{selectedLibrary.label}</strong>
          </div>
        )}
        {selectedLibrary && (
          <div
            className="sensemaking-cue"
            data-testid="design-visible-sensemaking"
            data-sensemaking-check={
              selectedLibrary.classroomSensemaking.studentCheck
            }
            data-sensemaking-answer={
              selectedLibrary.classroomSensemaking.expectedAnswer
            }
            data-sensemaking-evidence={
              selectedLibrary.classroomSensemaking.evidenceCue
            }
            data-sensemaking-clip={selectedLibrary.classroomSensemaking.clipSlot}
          >
            <span className="cue-title">{classroomCueTitleFor("design")}</span>
            <strong>
              {selectedLibrary.classroomSensemaking.directTranslation}
            </strong>
            <small>{selectedLibrary.classroomSensemaking.tryThis}</small>
            {selectedAssessment && (
              <small
                data-testid="classroom-assessment-prompt"
                data-assessment-key={project.settings.classroomAssessmentKey}
                data-assessment-kind={selectedAssessment.kind}
              >
                {formatClassroomAssessmentPrompt(selectedAssessment)}
              </small>
            )}
          </div>
        )}
        {selectedUseExample && (
          <DeferredClassroomExampleVideo example={selectedUseExample} kit={project.settings.physicalKit} showQuestion={!selectedAssessment} />
        )}
      </StageLeftSummary>
    </div>
  );
};
