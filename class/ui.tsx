// Pieces every teacher page section shares.
import { useId, type ReactNode } from 'react';
import type { ConfirmRequest } from './ConfirmDialog';
import type { TeacherApi } from './teacherApi';
import type { ActionMessage, OnError } from './useAction';

/** What the page hands each section: the API, the site address for cards and links, errors, and the confirmation. */
export type PageTools = {
  api: TeacherApi;
  siteUrl: string;
  onError: OnError;
  confirm: (request: ConfirmRequest) => void;
};

/** A section's result line: always in the page, so screen readers announce each new result. */
export const ActionLine = ({ message, testId }: { message: ActionMessage | null; testId?: string }) =>
  <p className="action-line" role="status" aria-live="polite" data-tone={message?.tone} data-testid={testId}>{message?.text}</p>;

/**
 * One name field and its buttons (Create class, Add group, and both renames): the label above, the
 * field and buttons on one row that wraps on a phone, and the hint below.
 */
export const NameForm = ({ label, value, onChange, onSubmit, maxLength, submit, canSubmit, primary = false, busy = false,
  inputDisabled = false, placeholder, hint, autoFocus = false, onCancel }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  maxLength: number;
  submit: ReactNode;
  canSubmit: boolean;
  primary?: boolean;
  busy?: boolean;
  inputDisabled?: boolean;
  placeholder?: string;
  hint?: string;
  autoFocus?: boolean;
  onCancel?: () => void;
}) => {
  const id = useId();
  return <form className="name-form" onSubmit={event => { event.preventDefault(); onSubmit(); }}>
    <label className="field-label" htmlFor={`${id}-name`}>{label}</label>
    <div className="field-row">
      <input id={`${id}-name`} value={value} maxLength={maxLength} placeholder={placeholder} disabled={inputDisabled}
        autoFocus={autoFocus} aria-describedby={hint ? `${id}-hint` : undefined} onChange={event => onChange(event.target.value)}
        onKeyDown={event => { if (event.key === 'Escape' && onCancel) { event.preventDefault(); onCancel(); } }} />
      {/* Save and Cancel wrap together, so Cancel never sits alone on a line. */}
      <span className="field-actions">
        <button type="submit" className={primary ? 'button primary' : 'button'} disabled={!canSubmit} aria-busy={busy || undefined}>{submit}</button>
        {onCancel && <button type="button" className="button quiet" onClick={onCancel}>Cancel</button>}
      </span>
    </div>
    {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
  </form>;
};
