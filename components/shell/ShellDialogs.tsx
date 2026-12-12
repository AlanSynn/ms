import { useRef, type ReactNode } from 'react';
import { useModalDialog } from '../../hooks/useModalDialog';
import { APP_MENU_GROUPS, commandById, commandShortcutListText } from '../../utils/appCommands';

const APP_VERSION = __APP_VERSION__;

/** Shared frame on the shared modal contract (Close takes focus first); a backdrop click also closes. */
const ShellDialog = ({ titleId, title, 'data-testid': testId, onClose, children }: {
  titleId: string;
  title: ReactNode;
  'data-testid': string;
  onClose: () => void;
  children: ReactNode;
}) => {
  const dialogRef = useRef<HTMLElement>(null);
  useModalDialog(true, dialogRef, onClose);
  return <div className="modal-backdrop" onMouseDown={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="modal-sheet shortcut-help-dialog" data-testid={testId} tabIndex={-1}>
      <div className="flex items-start justify-between gap-4">
        <div>{title}</div>
        <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
      </div>
      {children}
    </section>
  </div>;
};

export const ShortcutHelpDialog = ({ onClose }: { onClose: () => void }) => <ShellDialog
  titleId="shortcut-help-title"
  title={<h3 id="shortcut-help-title">Shortcuts</h3>}
  data-testid="shortcut-help-dialog"
  onClose={onClose}
>
  <div className="shortcut-help-grid">
    {APP_MENU_GROUPS.map(group => <section key={group.id} className="shortcut-help-group">
      <h4>{group.label}</h4>
      {group.commandIds.map(id => {
        const command = commandById(id);
        const shortcuts = commandShortcutListText(command);
        return <div key={id} className="shortcut-help-row">
          <span>{command.label}</span>
          {shortcuts && <kbd>{shortcuts}</kbd>}
        </div>;
      })}
    </section>)}
  </div>
</ShellDialog>;

export const AboutDialog = ({ onClose }: { onClose: () => void }) => <ShellDialog
  titleId="about-title"
  title={<>
    <h3 id="about-title">MotionCraft</h3>
    <p className="mt-2 text-sm font-bold text-slate-500">Projects stay local.</p>
  </>}
  data-testid="about-dialog"
  onClose={onClose}
>
  <div className="shortcut-help-grid">
    <div className="shortcut-help-row"><span>Version</span><kbd>v{APP_VERSION}</kbd></div>
    <div className="shortcut-help-row"><span>Release</span><kbd>classroom static web</kbd></div>
    <div className="shortcut-help-row"><span>Data</span><kbd>browser autosave · files</kbd></div>
    <div className="shortcut-help-row"><span>Feedback</span><kbd>public · only on Send</kbd></div>
    <div className="shortcut-help-row"><span>Project</span><kbd>MotionCraft</kbd></div>
  </div>
</ShellDialog>;
