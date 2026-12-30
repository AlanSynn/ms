import { useReducer, useRef, useState } from "react";
import type { MechanismType } from "../../../types";
import { questionCardFor, type QuestionChoice } from "../../../utils/classroomContent";
import { QUESTION_KIND_NAMES } from "../../../utils/classroomQuestions";
import { LAYERS, LAYER_FEATURES } from "../../../utils/shownLayers";
import { useShownLayers } from "../../shell/CanvasBar";
import type { FeatureId } from "../../../utils/featureDestinations";

/**
 * The question that somebody took last, for each step of a project. It stands above the steps, so whoever comes back to
 * one finds it again. No project holds it, and it ends with the page.
 */
const taken = new Map<string, QuestionChoice>();

/** The question beside the simulation. It asks and says where to look; the answers are for the teacher, so it has none. */
export const QuestionCard = ({
  projectId,
  assessmentKey,
  mechanismType,
  step,
  onShowTool,
}: {
  projectId: string;
  assessmentKey: string;
  mechanismType: MechanismType;
  step: "foundry" | "design";
  /** Opens the list Show under the canvas at the layer and does not switch it. */
  onShowTool: (tool: FeatureId) => void;
}) => {
  const place = `${step} ${assessmentKey} ${projectId}`;
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const [hintFor, setHintFor] = useState<string>();
  const [choosing, setChoosing] = useState(false);
  const [shown] = useShownLayers();
  const questionRef = useRef<HTMLParagraphElement>(null);
  const card = questionCardFor(mechanismType, assessmentKey, step, taken.get(place));
  if (!card) return null;
  const { question, number, count, next, kinds } = card;
  const showHint = hintFor === question.prompt;
  const layer = (Object.keys(LAYER_FEATURES) as Array<keyof typeof LAYER_FEATURES>).find((id) => LAYER_FEATURES[id] === question.tool);
  const take = ({ stage, kind }: QuestionChoice) => {
    taken.set(place, { stage, kind });
    setChoosing(false);
    redraw();
    // The button that was pressed can be gone now. From here a screen reader reads the new question.
    questionRef.current?.focus({ preventScroll: true });
  };
  return (
    <section className="question-card" aria-label="Question" data-testid="question-card">
      <p className="question-card-label">
        {number > 0 && count > 1 && `Question ${number} of ${count} · `}
        {QUESTION_KIND_NAMES[question.kind]}
      </p>
      <p
        ref={questionRef}
        tabIndex={-1}
        className="question-card-text"
        data-testid="classroom-assessment-prompt"
        data-assessment-key={assessmentKey}
        data-assessment-kind={question.kind}
      >
        {question.prompt}
      </p>
      <div className="question-card-cues">
        <p>Try: {question.tryThis}</p>
        <div className="question-card-look">
          <p>Look: {question.lookAt}{layer && !shown[layer] && `. Turn on ${LAYERS[layer]}.`}</p>
          {layer && (
            <button
              type="button"
              className="blueprint-pill"
              aria-label={`Show me ${LAYERS[layer]}`}
              onClick={() => onShowTool(LAYER_FEATURES[layer])}
            >
              Show me
            </button>
          )}
        </div>
      </div>
      <div className="question-card-actions">
        <button
          type="button"
          className="blueprint-pill"
          aria-expanded={showHint}
          onClick={() => setHintFor(showHint ? undefined : question.prompt)}
        >
          {showHint ? "Hide hint" : "Hint"}
        </button>
        {next && (
          <button type="button" className="blueprint-pill" onClick={() => take(next)}>
            Next question
          </button>
        )}
        {kinds.length > 1 && (
          <button
            type="button"
            className="question-card-change"
            aria-expanded={choosing}
            onClick={() => setChoosing(!choosing)}
          >
            Change question
          </button>
        )}
      </div>
      {choosing && kinds.length > 1 && (
        <div className="question-card-actions" role="group" aria-label="Kinds of question">
          {kinds.map((other) => (
            <button
              key={other.kind}
              type="button"
              className={`chip ${other.kind === question.kind ? "active" : ""}`}
              aria-pressed={other.kind === question.kind}
              onClick={() => take(other)}
            >
              {QUESTION_KIND_NAMES[other.kind]}
            </button>
          ))}
        </div>
      )}
      {showHint && <p className="question-card-cues">Hint: {question.hint}</p>}
    </section>
  );
};
