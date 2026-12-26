// Pieces every teacher page section shares.
import { useEffect, useId, useRef, type ReactNode } from 'react';
import type { ConfirmRequest } from './ConfirmDialog';
import type { TeacherApi } from './teacherApi';
import type { ActionMessage, OnError } from './useAction';

/**
 * What the page hands each section: the API, the site address for cards and links, errors, the
 * confirmation, and the way back to sign-in once the account is gone.
 */
export type PageTools = {
  api: TeacherApi;
  siteUrl: string;
  onError: OnError;
  confirm: (request: ConfirmRequest) => void;
  signedOut: (text: string) => void;
};

/** A section's result line: always in the page, so screen readers announce each new result. */
export const ActionLine = ({ message, testId }: { message: ActionMessage | null; testId?: string }) =>
  <p className="action-line" role="status" aria-live="polite" data-tone={message?.tone} data-testid={testId}>{message?.text}</p>;

/**
 * One name field and its buttons (Create class, Add group, and both renames): the label above, the
 * field and buttons on one row that wraps on a phone, and the hint below.
 */
export const NameForm = ({ label, value, onChange, onSubmit, maxLength, submit, canSubmit, primary = false, busy = false,
  inputDisabled = false, placeholder, hint, autoFocus = false, selectOnFocus = false, onCancel }: {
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
  /** For a name the field suggests: typing replaces it. */
  selectOnFocus?: boolean;
  onCancel?: () => void;
}) => {
  const id = useId();
  return <form className="name-form" onSubmit={event => { event.preventDefault(); onSubmit(); }}>
    <label className="field-label" htmlFor={`${id}-name`}>{label}</label>
    <div className="field-row">
      <input id={`${id}-name`} value={value} maxLength={maxLength} placeholder={placeholder} disabled={inputDisabled}
        autoFocus={autoFocus} aria-describedby={hint ? `${id}-hint` : undefined} onChange={event => onChange(event.target.value)}
        onFocus={selectOnFocus ? event => event.target.select() : undefined}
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

/**
 * The control that opened an inline form, focused again when the form closes, so a keyboard
 * user is not left at the top of the page. Focus that already moved elsewhere stays there, and a
 * control still disabled while its section finishes the save is focused once it is enabled.
 */
export const useFocusOnClose = <T extends HTMLButtonElement>(open: boolean) => {
  const ref = useRef<T>(null);
  const wasOpen = useRef(open);
  const pending = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open) pending.current = true;
    wasOpen.current = open;
    if (open) pending.current = false;
    if (!pending.current) return;
    if (document.activeElement && document.activeElement !== document.body) { pending.current = false; return; }
    if (!ref.current || ref.current.disabled) return;
    ref.current.focus({ preventScroll: true });
    pending.current = false;
  });
  return ref;
};
