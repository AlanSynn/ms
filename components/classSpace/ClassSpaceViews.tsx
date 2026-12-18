// Class space views (DESIGN.md "Class space"): the status chip, the Project
// pane card, and the dialogs. Loaded with the class space, never at startup.
import { lazy, Suspense, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AlertTriangle, Check, Copy, Link2, LoaderCircle, LogOut, Plus, Users, WifiOff } from 'lucide-react';
import { DEVICE_KIND_LABELS, type ProjectSummary } from '../../shared/classProtocol';
import { useModalDialog } from '../../hooks/useModalDialog';
import type { ClassSync } from '../../runtime/classSpace/classSync';
import type { ClassSyncState } from '../../runtime/classSpace/classSyncModel';
import './classSpace.css';

const EarlierVersionPreview = lazy(async () => ({
  default: (await import('../stages/project/EarlierVersionPreview')).EarlierVersionPreview,
}));

const useClassState = (sync: ClassSync) => useSyncExternalStore(sync.subscribe, sync.getState);

const savedTime = (at: number) => {
  const date = new Date(at);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

/** Uppercase, card characters only, shown as two groups of four. */
const typedCode = (value: string) => {
  const compact = value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 8);
  return compact.length > 4 ? `${compact.slice(0, 4)}-${compact.slice(4)}` : compact;
};

const CHIP: Record<Exclude<ClassSyncState['status'], 'none'>, { tone?: 'ready' | 'blocker'; icon: ReactNode; label: string }> = {
  saved: { tone: 'ready', icon: <Check size={14} aria-hidden="true" />, label: 'Saved to class' },
  saving: { icon: <LoaderCircle size={14} aria-hidden="true" />, label: 'Saving to class…' },
  offline: { icon: <WifiOff size={14} aria-hidden="true" />, label: 'Saved on this computer' },
  'signed-out': { tone: 'blocker', icon: <AlertTriangle size={14} aria-hidden="true" />, label: 'Group card needed' },
  choose: { tone: 'blocker', icon: <AlertTriangle size={14} aria-hidden="true" />, label: 'Choose a version' },
};

export const ClassStatusChip = ({ sync }: { sync: ClassSync }) => {
  const state = useClassState(sync);
  if (state.status === 'none') {
    // A device in a group working on a project the group does not have yet.
    if (!state.session || state.link) return null;
    return <span className="class-chip" data-testid="class-status" data-class-status="unlinked">
      <Users size={14} aria-hidden="true" />Not in class
      <button type="button" className="btn-secondary" data-testid="class-save-to-group" disabled={Boolean(state.busy)}
        onClick={() => void sync.saveCurrentToGroup()}>Save to group</button>
    </span>;
  }
  const chip = CHIP[state.status];
  return <span className="class-chip" data-tone={chip.tone} data-testid="class-status" data-class-status={state.status}
    title={state.status === 'saved' && state.savedAt ? `Saved ${savedTime(state.savedAt)}` : undefined}>
    {chip.icon}{chip.label}
    {state.status === 'signed-out' && <button type="button" className="btn-secondary" onClick={() => sync.openGroupCard()}>Group card</button>}
    {state.status === 'choose' && <button type="button" className="btn-secondary" onClick={() => sync.reopenRace()}>Choose</button>}
  </span>;
};

/** The Project pane's class card, shown once this device joined a group or continues a group project. */
export const ClassProjectCard = ({ sync }: { sync: ClassSync }) => {
  const state = useClassState(sync);
  if (!state.session && !state.link) return null;
  return <section className="class-card" data-testid="class-space-card" aria-label="Class">
    <div className="section-title">Class</div>
    {state.session && <div className="class-card-names">
      <strong>{state.session.groupName}</strong>
      <span>{state.session.className}</span>
    </div>}
    <ClassStatusChip sync={sync} />
    {state.link && <span className="class-card-project" data-capture-mask>{state.link.projectName}</span>}
    <div className="grid gap-2">
      {state.link && state.session && <button type="button" className="btn-secondary justify-start" data-testid="class-share-link" onClick={() => void sync.share()}>
        <Link2 size={16} aria-hidden="true" /> Share link
      </button>}
      <button type="button" className="btn-secondary justify-start" data-testid="class-open-group-card" onClick={() => sync.openGroupCard()}>
        <Users size={16} aria-hidden="true" /> Group card
      </button>
    </div>
    {state.share && !state.share.copied && <input className="class-share-url" data-testid="class-share-url" readOnly aria-label="Share link"
      value={state.share.url} onFocus={event => event.currentTarget.select()} />}
    {state.notice && <p className="class-card-notice" role="status" data-testid="class-notice">{state.notice}</p>}
  </section>;
};

const ClassDialog = ({ titleId, onClose, children, wide, testId }: {
  titleId: string; onClose: () => void; children: ReactNode; wide?: boolean; testId: string;
}) => {
  const ref = useRef<HTMLElement>(null);
  useModalDialog(true, ref, onClose);
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} data-testid={testId}
      className={`modal-sheet ${wide ? 'class-view-sheet' : 'class-dialog'}`}>
      {children}
    </section>
  </div>;
};

const ProjectOption = ({ project, onOpen }: { project: ProjectSummary; onOpen: () => void }) =>
  <button type="button" className="class-project-option" data-testid="class-project-option" data-project-id={project.id} onClick={onOpen}>
    <strong data-capture-mask>{project.name}</strong>
    <span>{project.head ? `Saved ${savedTime(project.head.savedAt)} on ${DEVICE_KIND_LABELS[project.head.deviceKind]}` : 'Empty'}</span>
  </button>;

const GroupCardDialog = ({ sync, state }: { sync: ClassSync; state: ClassSyncState }) => {
  const dialog = state.dialog?.kind === 'group' ? state.dialog : undefined;
  const [code, setCode] = useState(() => typedCode(dialog?.code ?? ''));
  const [remember, setRemember] = useState(false);
  if (!dialog) return null;
  const close = () => sync.closeDialog();
  if (!state.session) {
    return <ClassDialog titleId="class-group-title" onClose={close} testId="class-group-dialog">
      <form className="class-dialog-body" onSubmit={event => { event.preventDefault(); void sync.join(code, remember); }}>
        <div className="flex items-start justify-between gap-4">
          <h3 id="class-group-title">Group card</h3>
          <button type="button" className="btn-secondary" onClick={close}>Close</button>
        </div>
        <label className="class-field">
          <span>Code</span>
          <input className="class-code-input" data-testid="class-code-input" data-autofocus value={code} placeholder="ABCD-EFGH"
            autoComplete="off" autoCapitalize="characters" spellCheck={false} inputMode="text" maxLength={9}
            aria-invalid={dialog.error ? true : undefined} aria-describedby={dialog.error ? 'class-code-error' : undefined}
            onChange={event => setCode(typedCode(event.currentTarget.value))} />
        </label>
        {dialog.error && <p id="class-code-error" className="class-field-error" role="alert" data-testid="class-code-error">{dialog.error}</p>}
        <label className="class-toggle-row">
          <input type="checkbox" data-testid="class-remember" checked={remember} onChange={event => setRemember(event.currentTarget.checked)} />
          Stay signed in on this device
        </label>
        <button type="submit" className="btn-primary justify-center" data-testid="class-join" disabled={dialog.busy}>
          {dialog.busy ? 'Joining…' : 'Join'}
        </button>
      </form>
    </ClassDialog>;
  }
  return <ClassDialog titleId="class-group-title" onClose={close} testId="class-group-dialog">
    <div className="class-dialog-body">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 id="class-group-title">{state.session.groupName}</h3>
          <span className="class-dialog-detail">{state.session.className}</span>
        </div>
        <button type="button" className="btn-secondary" onClick={close}>Close</button>
      </div>
      {state.projects.length > 0 && <div className="class-project-list" data-testid="class-project-list">
        {state.projects.map(project => <ProjectOption key={project.id} project={project} onOpen={() => void sync.openProject(project)} />)}
      </div>}
      {state.busy && <p className="class-dialog-detail" role="status">{state.busy}</p>}
      {state.notice && <p className="class-card-notice" role="status">{state.notice}</p>}
      <div className="grid gap-2">
        <button type="button" className="btn-secondary justify-start" data-testid="class-save-current" onClick={() => void sync.saveCurrentToGroup()}>
          <Plus size={16} aria-hidden="true" /> Save current work to group
        </button>
        <button type="button" className="btn-secondary justify-start" data-testid="class-leave" onClick={() => void sync.leave()}>
          <LogOut size={16} aria-hidden="true" /> Leave group on this device
        </button>
      </div>
    </div>
  </ClassDialog>;
};

const RaceDialog = ({ sync, state }: { sync: ClassSync; state: ClassSyncState }) => {
  if (state.dialog?.kind !== 'race' || !state.race) return null;
  const device = state.race.head.head ? DEVICE_KIND_LABELS[state.race.head.head.deviceKind] : 'another device';
  return <ClassDialog titleId="class-race-title" onClose={() => sync.closeDialog()} testId="class-race-dialog">
    <div className="class-dialog-body">
      <h3 id="class-race-title">{state.session?.groupName ?? 'Your group'} saved on {device}</h3>
      <p>Nothing was lost. Your work is kept as its own version.</p>
      <div className="grid gap-2">
        <button type="button" className="btn-secondary justify-start" data-testid="class-use-latest" onClick={() => void sync.useLatest()}>Use the group&apos;s latest</button>
        <button type="button" className="btn-secondary justify-start" data-testid="class-keep-mine" onClick={() => void sync.keepMine()}>Keep mine</button>
        <button type="button" className="btn-secondary justify-start" onClick={() => sync.closeDialog()}>Decide later</button>
      </div>
    </div>
  </ClassDialog>;
};

const LeaseDialog = ({ sync, state }: { sync: ClassSync; state: ClassSyncState }) => {
  if (state.dialog?.kind !== 'lease') return null;
  const { project, lease } = state.dialog;
  return <ClassDialog titleId="class-lease-title" onClose={() => sync.closeDialog()} testId="class-lease-dialog">
    <div className="class-dialog-body">
      <h3 id="class-lease-title">Editing on {DEVICE_KIND_LABELS[lease.deviceKind]}</h3>
      <p>Someone in your group has this project open.</p>
      <div className="grid gap-2">
        {project.head && <button type="button" className="btn-secondary justify-start" data-testid="class-view-only" onClick={() => void sync.viewProject(project)}>View only</button>}
        {project.head && <button type="button" className="btn-secondary justify-start" data-testid="class-make-copy" onClick={() => void sync.copyProject(project)}>Make a copy</button>}
        <button type="button" className="btn-secondary justify-start" data-testid="class-edit-anyway" onClick={() => void sync.openProject(project, true)}>Edit anyway</button>
        <button type="button" className="btn-secondary justify-start" onClick={() => sync.closeDialog()}>Cancel</button>
      </div>
    </div>
  </ClassDialog>;
};

const ViewDialog = ({ sync, state }: { sync: ClassSync; state: ClassSyncState }) => {
  if (state.dialog?.kind !== 'view' || !state.view) return null;
  const view = state.view;
  const close = () => sync.closeDialog();
  if (view.state !== 'ready') {
    return <ClassDialog titleId="class-view-title" onClose={close} testId="class-view-dialog">
      <div className="class-dialog-body">
        <div className="flex items-start justify-between gap-4">
          <h3 id="class-view-title">Shared project</h3>
          <button type="button" className="btn-secondary" onClick={close}>Close</button>
        </div>
        {view.state === 'loading' ? <p role="status">Opening…</p> : <p className="class-field-error" role="alert" data-testid="class-view-error">{view.message}</p>}
        {view.state === 'failed' && view.needsCard && <button type="button" className="btn-secondary justify-start" onClick={() => sync.openGroupCard()}>
          <Users size={16} aria-hidden="true" /> Group card
        </button>}
      </div>
    </ClassDialog>;
  }
  return <ClassDialog titleId="class-view-title" onClose={close} wide testId="class-view-dialog">
    <h3 id="class-view-title" className="sr-only">{view.title}</h3>
    <Suspense fallback={<p role="status">Opening…</p>}>
      <EarlierVersionPreview
        preview={{ project: view.project, entry: { id: view.versionId, createdAt: view.createdAt, name: view.detail, description: '' } }}
        onRestore={() => void sync.copyView()}
        onBack={close}
        labels={{ heading: view.title, action: 'Make a copy', actionTitle: 'Make a copy to edit. Current work will be kept.', actionIcon: <Copy size={14} aria-hidden="true" />, back: 'Close' }}
      />
    </Suspense>
  </ClassDialog>;
};

/** The class space dialogs, mounted beside the app's other dialogs. */
export const ClassLayer = ({ sync }: { sync: ClassSync }) => {
  const state = useClassState(sync);
  if (!state.dialog) return null;
  // The Group card form starts fresh each time it opens and after joining; a failed join keeps what was typed.
  return <>
    <GroupCardDialog key={state.dialog.kind === 'group' ? `group:${state.session?.groupId ?? ''}` : 'closed'} sync={sync} state={state} />
    <RaceDialog sync={sync} state={state} />
    <LeaseDialog sync={sync} state={state} />
    <ViewDialog sync={sync} state={state} />
  </>;
};
