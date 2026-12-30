import { useState } from "react";

import { MiniNumber, Toggle } from "../../ui/InspectorControls";
import { stageNavLabel } from "../../shell/workflowStages";
import {
  EditorStageFrame,
  StageLeftSummary,
  canvasPane,
  inspectorPane,
  workflowPane,
} from "../stageLayout";
import type { AppStage, ProjectAction, ProjectState } from "../../../types";
import { physicalKitPreset } from "../../../utils/coordinates";
import {
  CLASSROOM_ASSESSMENT_BUNDLES,
  resolveClassroomAssessmentBundle,
} from "../../../utils/classroomContent";
import { QUESTION_KIND_NAMES } from "../../../utils/classroomQuestions";
import { formatGridReadout } from "../../../utils/units";
import { BuildWithField } from "./BuildWithField";
import {
  AdvancedSettingsSection,
  OPTIONS_SECTION_MANIFEST,
  SelectField,
  SettingsGroup,
  SettingsSection,
  optionSection,
  optionSectionAnchor,
} from "./OptionsSettingsControls";

// Theme, Part panel, Snap quality, export Format, Download file and Grid units
// are no longer shown: none of them changed anything outside this page. Their
// values stay in ProjectState so older project files still open unchanged.

// The spacings that a new board may have. Card gears have too little card around their axle when the holes are closer, and are so
// large when they are farther apart that no mechanism comes near the drawn motion. A file keeps the spacing that it was saved with.
const BOARD_SPACING_MM = { min: 10, max: 30 };

// Advanced stays open across stage switches for the rest of the page session.
let advancedOpenThisSession = false;

export const Options = ({
  project,
  dispatch,
  goStage,
}: {
  project: ProjectState;
  dispatch: (action: ProjectAction) => void;
  goStage: (stage: AppStage) => void;
}) => {
  const kit = project.settings.physicalKit;
  const updateSettings = (settings: Partial<ProjectState["settings"]>) =>
    dispatch({ type: "update_settings", settings });
  const updateKit = (
    physicalKit: Partial<ProjectState["settings"]["physicalKit"]>,
  ) => updateSettings({ physicalKit: { ...kit, ...physicalKit } });
  const durationSeconds = Number(
    (project.settings.animationDurationMs / 1000).toFixed(1),
  );
  const questions = resolveClassroomAssessmentBundle(
    project.settings.classroomAssessmentKey,
  );
  // Every mechanism that students can choose has a question of each kind, so one stands for all.
  const asked = questions.bundle.prompts["4bar"].map(
    ({ stage, kind }) => `${QUESTION_KIND_NAMES[kind]} in ${stageNavLabel(stage)}`,
  );
  // Preset boards fix their hole spacing; only a custom board edits it.
  const customBoard = kit.profileKey === "custom";
  const [advancedOpen, setAdvancedOpenState] = useState(advancedOpenThisSession);
  const setAdvancedOpen = (open: boolean) => {
    advancedOpenThisSession = open;
    setAdvancedOpenState(open);
  };
  return (
    <EditorStageFrame
      stage="options"
      className="options-stage-frame"
      layout={{
        workflow: workflowPane(
          <div className="stage-pane-stack">
            <StageLeftSummary
              project={project}
              title="Options"
              stage="options"
              goStage={goStage}
            >
              <nav className="stage-option-list" aria-label="Options sections">
                {OPTIONS_SECTION_MANIFEST.map((section) => (
                  <a
                    key={section.id}
                    className="workspace-side-link"
                    href={`#${optionSectionAnchor(section.id)}`}
                    onClick={section.id === "advanced" ? () => setAdvancedOpen(true) : undefined}
                  >
                    {section.label}
                  </a>
                ))}
              </nav>
            </StageLeftSummary>
          </div>,
        ),
        canvas: canvasPane(
          <div
            className="options-workspace workspace"
            data-testid="options-settings-workspace"
          >
            <div className="options-settings-grid">
              <SettingsSection section={optionSection("workspace")}>
                <SelectField
                  label="Preview quality"
                  value={project.settings.performancePreset}
                  onChange={(performancePreset) =>
                    updateSettings({
                      performancePreset:
                        performancePreset as ProjectState["settings"]["performancePreset"],
                    })
                  }
                >
                  <option value="high">High</option>
                  <option value="balanced">Balanced</option>
                  <option value="fast">Fast</option>
                </SelectField>
                <MiniNumber
                  label="Animation speed"
                  featureId="options.animationSpeed"
                  value={project.settings.animationSpeed}
                  min={0.1}
                  max={5}
                  step={0.1}
                  onChange={(animationSpeed) =>
                    updateSettings({ animationSpeed })
                  }
                />
                <Toggle
                  label="Show toolbar"
                  checked={project.settings.toolbarVisible}
                  onChange={(toolbarVisible) =>
                    updateSettings({ toolbarVisible })
                  }
                />
              </SettingsSection>
              <SettingsSection section={optionSection("saving")}>
                <Toggle
                  label="Enable autosave"
                  checked={project.settings.autosave}
                  onChange={(autosave) => updateSettings({ autosave })}
                />
                <MiniNumber
                  label="Autosave seconds"
                  value={project.settings.autosaveIntervalSeconds}
                  min={1}
                  max={600}
                  step={1}
                  disabled={!project.settings.autosave}
                  onChange={(autosaveIntervalSeconds) =>
                    updateSettings({ autosaveIntervalSeconds })
                  }
                />
              </SettingsSection>
              <SettingsSection section={optionSection("fabrication")}>
                {__MOTIONCRAFT_KIT_PILOT__ && (
                  <BuildWithField project={project} dispatch={dispatch} />
                )}
                <SelectField
                  label="Board"
                  value={kit.profileKey}
                  onChange={(profileKey) =>
                    updateSettings({
                      physicalKit: physicalKitPreset(profileKey, kit),
                    })
                  }
                >
                  <option value="letter-15x15-2cm">Letter, 15 × 15 holes</option>
                  <option value="letter-12x12-2cm">Letter, 12 × 12 holes</option>
                  <option value="custom">Custom</option>
                </SelectField>
                {customBoard && (
                  <MiniNumber
                    label="Hole spacing"
                    unit=" mm"
                    value={kit.gridPitchMm}
                    {...BOARD_SPACING_MM}
                    step={1}
                    onChange={(gridPitchMm) =>
                      updateKit({
                        gridPitchMm: Math.min(BOARD_SPACING_MM.max, Math.max(BOARD_SPACING_MM.min, gridPitchMm)),
                      })
                    }
                  />
                )}
                <p className="settings-note" data-testid="grid-cell-readout">
                  {formatGridReadout(kit, project.settings.gridUnit)}
                </p>
                {/* A kit build uses the kit's own parts, so MotionCraft's kit-or-custom choice does not apply. */}
                {!(__MOTIONCRAFT_KIT_PILOT__ && kit.buildKit) && (
                  <SelectField
                    label="Parts"
                    helpId="options.fabricationExport"
                    value={kit.exportMode}
                    onChange={(exportMode) =>
                      updateKit({
                        exportMode:
                          exportMode as ProjectState["settings"]["physicalKit"]["exportMode"],
                      })
                    }
                  >
                    <option value="both">Kit and custom</option>
                    <option value="prefab-board">Kit only</option>
                    <option value="custom-parts">Custom only</option>
                  </SelectField>
                )}
                <Toggle
                  label="Strict checks"
                  helpId="options.strictChecks"
                  checked={project.settings.fabricationReadyMode}
                  onChange={(fabricationReadyMode) =>
                    updateSettings({ fabricationReadyMode })
                  }
                />
              </SettingsSection>
              <AdvancedSettingsSection
                section={optionSection("advanced")}
                open={advancedOpen}
                onOpenChange={setAdvancedOpen}
              >
                <SettingsGroup title="Motion" testId="options-advanced-motion">
                  <MiniNumber
                    label="Duration"
                    unit=" s"
                    value={durationSeconds}
                    min={0.1}
                    max={60}
                    step={0.1}
                    onChange={(seconds) =>
                      updateSettings({
                        animationDurationMs: Math.round(seconds * 1000),
                      })
                    }
                  />
                  <SelectField
                    label="Timing profile"
                    value={project.settings.timingProfile}
                    onChange={(timingProfile) =>
                      updateSettings({
                        timingProfile:
                          timingProfile as ProjectState["settings"]["timingProfile"],
                      })
                    }
                  >
                    <option value="linear">Linear</option>
                    <option value="ease-in">Ease in</option>
                    <option value="ease-out">Ease out</option>
                    <option value="ease-in-out">Ease in/out</option>
                    <option value="realtime">Realtime</option>
                    <option value="slow">Slow</option>
                    <option value="presentation">Presentation</option>
                  </SelectField>
                  <MiniNumber
                    label="Friction"
                    value={project.settings.simulationFriction}
                    min={0}
                    max={2}
                    step={0.01}
                    onChange={(simulationFriction) =>
                      updateSettings({ simulationFriction })
                    }
                  />
                  <MiniNumber
                    label="Mass"
                    unit=" kg"
                    value={project.settings.simulationMassKg}
                    min={0.05}
                    max={10}
                    step={0.05}
                    onChange={(simulationMassKg) =>
                      updateSettings({ simulationMassKg })
                    }
                  />
                </SettingsGroup>
                <SettingsGroup title="Teacher" testId="options-advanced-teacher">
                  {/* An older project can name a set of its own, maybe with the name of a school. It stays until somebody
                      chooses another one, and no report shows it. */}
                  <div data-capture-mask={questions.isFallback || undefined}>
                    <SelectField
                      label="Questions"
                      value={questions.requestedKey}
                      onChange={(classroomAssessmentKey) =>
                        updateSettings({ classroomAssessmentKey })
                      }
                    >
                      {Object.values(CLASSROOM_ASSESSMENT_BUNDLES).map(({ key, label }) => (
                        <option key={key} value={key}>{label}</option>
                      ))}
                      {questions.isFallback && (
                        <option value={questions.requestedKey}>{questions.requestedKey}</option>
                      )}
                    </SelectField>
                  </div>
                  <p
                    className="settings-note"
                    data-testid="options-assessment-status"
                    data-requested-assessment-key={questions.requestedKey}
                    data-active-assessment-key={questions.activeKey}
                  >
                    {questions.isFallback ? "This version does not have this set and asks the usual questions."
                      : asked.length ? `Asks: ${asked.join(", ")}` : "No question card in any step"}
                  </p>
                </SettingsGroup>
                <SettingsGroup title="Diagnostics" testId="options-advanced-diagnostics">
                  <Toggle
                    label="Dev mode"
                    helpId="options.devMode"
                    checked={project.settings.debugVisuals}
                    onChange={(debugVisuals) => updateSettings({ debugVisuals })}
                  />
                  <Toggle
                    label="Import details"
                    checked={project.settings.detailedProcessingSteps}
                    onChange={(detailedProcessingSteps) =>
                      updateSettings({ detailedProcessingSteps })
                    }
                  />
                </SettingsGroup>
              </AdvancedSettingsSection>
            </div>
          </div>,
        ),
        inspector: inspectorPane(null),
      }}
    />
  );
};
