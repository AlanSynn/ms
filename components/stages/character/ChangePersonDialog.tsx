import { useRef } from "react";
import { createPortal } from "react-dom";

import { useModalDialog } from "../../../hooks/useModalDialog";
import type { ProjectState } from "../../../types";
import { withPerson } from "../../../utils/people";
import { PeopleGrid } from "../../shell/PeopleGrid";

export const ChangePersonDialog = ({ project, onChange, onClose }: {
  project: ProjectState;
  onChange: (project: ProjectState) => void;
  onClose: () => void;
}) => {
  const dialogRef = useRef<HTMLElement>(null);
  useModalDialog(true, dialogRef, onClose);
  return createPortal(
    <div className="modal-backdrop">
      <section ref={dialogRef} className="modal-sheet getting-started-dialog wide" role="dialog" aria-modal="true"
        aria-labelledby="change-person-title" data-testid="change-person-dialog" tabIndex={-1}>
        <div className="getting-started-head">
          <h2 id="change-person-title">Pick a person.</h2>
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
        </div>
        <PeopleGrid onPick={(_, id) => { onChange(withPerson(project, id)); onClose(); }} />
      </section>
    </div>, document.body);
};
