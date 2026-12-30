import type { ClassroomLessonTemplate } from "../../../utils/project";

export const CharacterLessonOwnership = ({
  activeClassroomLesson,
  hasCharacter,
  onEditCharacter,
  onResetLesson,
}: {
  activeClassroomLesson?: ClassroomLessonTemplate;
  hasCharacter: boolean;
  onEditCharacter: () => void;
  onResetLesson: () => void;
}) => {
  if (!activeClassroomLesson) return null;

  return (
    <section
      className="lesson-ownership-cluster mt-4"
      data-testid="character-make-it-yours"
      aria-label="Make it yours"
      data-change-cue={activeClassroomLesson.changeCue}
      data-build-cue={activeClassroomLesson.buildCue}
    >
      <div className="lesson-ownership-head">
        <div className="section-title">Make it yours</div>
        <span>{activeClassroomLesson.outcome}</span>
      </div>
      <div className="lesson-ownership-cues">
        <span>{hasCharacter ? "Edit parts" : "Paint it"}</span>
        <span>{hasCharacter ? "Place joints" : "Change shape"}</span>
        <span>Change path</span>
        <span>Fit mechanism</span>
      </div>
      <div className="lesson-ownership-actions">
        {hasCharacter && (
          <button type="button" className="btn-secondary" onClick={onEditCharacter}>
            Edit rig
          </button>
        )}
        <button type="button" className="btn-secondary" onClick={onResetLesson}>
          Reset
        </button>
      </div>
    </section>
  );
};
