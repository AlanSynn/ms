// The teacher page's one confirmation (DESIGN.md "Teacher page"): it names what
// will change, Cancel takes focus, a delete confirms with Error text, and the
// action says what it is doing until the Worker answers.
import { useRef, type ReactNode } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';

export type ConfirmRequest = {
  title: string;
  body: ReactNode;
  action: string;
  /** The action button while it runs, such as "Deleting…". */
  working: string;
  danger?: boolean;
  run: () => Promise<void>;
};

export const ConfirmDialog = ({ request, busy, onCancel, onConfirm }: {
  request: ConfirmRequest | null;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalDialog(Boolean(request), dialogRef, () => { if (!busy) onCancel(); });
  if (!request) return null;
  return <div className="dialog-backdrop">
    <div ref={dialogRef} className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title"
      aria-describedby="confirm-body" tabIndex={-1} data-testid="teacher-confirm">
      <h2 id="confirm-title">{request.title}</h2>
      <div id="confirm-body" className="dialog-body">{request.body}</div>
      <div className="dialog-actions">
        <button type="button" className="button" data-autofocus disabled={busy} onClick={onCancel}>Cancel</button>
        <button type="button" className={request.danger ? 'button danger' : 'button primary'} disabled={busy} aria-busy={busy || undefined}
          onClick={onConfirm}>
          {busy ? request.working : request.action}
        </button>
      </div>
    </div>
  </div>;
};
