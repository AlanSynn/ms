// Class space views (DESIGN.md "Class space"): the status chip, the Project
// pane card, and the dialogs. Loaded with the class space, never at startup.
// The Group card dialog's steps are in GroupCardDialog.tsx.
import { useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { AlertTriangle, Check, Link2, LoaderCircle, RefreshCw, Users, WifiOff } from 'lucide-react';
import { useModalDialog } from '../../hooks/useModalDialog';
import type { ClassSync } from '../../runtime/classSpace/classSync';
import { savedWhere, type ClassSyncState } from '../../runtime/classSpace/classSyncModel';
import { DEVICE_KIND_LABELS } from '../../shared/classProtocol';
import { GroupCardStep } from './GroupCardDialog';
import { GroupCardInvite } from './GroupCardInvite';
import { LeaseNotice, RaceNotice, ReadOnlyView } from './ClassNotices';
import { savedTime } from './classTime';
import './classSpace.css';

const useClassState = (sync: ClassSync) => useSyncExternalStore(sync.subscribe, sync.getState);

const CHIP: Record<Exclude<ClassSyncState['status'], 'none'>, { tone?: 'ready' | 'blocker'; icon: ReactNode; label: string }> = {
  saved: { tone: 'ready', icon: <Check size={14} aria-hidden="true" />, label: 'Saved to class' },
  saving: { icon: <LoaderCircle size={14} aria-hidden="true" />, label: 'Saving to class…' },
  newer: { tone: 'blocker', icon: <RefreshCw size={14} aria-hidden="true" />, label: 'Newer version' },
  offline: { icon: <WifiOff size={14} aria-hidden="true" />, label: 'Saved on this computer' },
  'signed-out': { tone: 'blocker', icon: <AlertTriangle size={14} aria-hidden="true" />, label: 'Group card needed' },
  choose: { tone: 'blocker', icon: <AlertTriangle size={14} aria-hidden="true" />, label: 'Choose a version' },
  'other-group': { icon: <Users size={14} aria-hidden="true" />, label: "Another group's work" },
};

/** `card`: the Project pane's class card, which names the group and has its own Group card button. */
export const ClassStatusChip = ({ sync, card = false }: { sync: ClassSync; card?: boolean }) => {
  const state = useClassState(sync);
  const groupCard = !card && <button type="button" className="btn-secondary" onClick={() => void sync.openGroupCard()}>Group card</button>;
  if (state.status === 'none') {
    const group = state.session?.groupName;
    if (group && state.open) {
      // A device in a group working on a project the group does not have yet.
      return <span className="class-chip" data-testid="class-status" data-class-status="unlinked">
        <Users size={14} aria-hidden="true" />Not in class
        <button type="button" className="btn-secondary" data-testid="class-save-to-group" title={`Save to ${group}`} disabled={Boolean(state.busy)}
          onClick={() => void sync.saveCurrentToGroup()}><span className="class-chip-name">Save to {group}</span></button>
      </span>;
    }
    if (group) {
      return !card && <span className="class-chip" data-testid="class-status" data-class-status="joined">
        <Users size={14} aria-hidden="true" /><span className="class-chip-name" title={group}>{group}</span>{groupCard}
      </span>;
    }
    // The class has not answered since the app opened, so the device cannot name its group.
    return state.connection === 'lost' ? <span className="class-chip" data-testid="class-status" data-class-status="unreachable">
      <WifiOff size={14} aria-hidden="true" />Working on this computer{groupCard}
    </span> : null;
  }
  const head = state.status === 'newer' ? state.projects.find(project => project.id === state.link?.projectId) : undefined;
  // Nothing waits here, so the news is who else works on it.
  const chip: typeof CHIP[keyof typeof CHIP] = state.status === 'saved' && state.editor
    ? { icon: <Users size={14} aria-hidden="true" />, label: `${DEVICE_KIND_LABELS[state.editor]} is editing` }
    : head ? { ...CHIP.newer, label: head.head?.restored ? 'Teacher restored a version' : `Newer version on ${savedWhere(head)}` } : CHIP[state.status];
  return <span className="class-chip" data-tone={chip.tone} data-testid="class-status" data-class-status={state.status}
    title={state.status === 'saved' && state.savedAt ? `Saved ${savedTime(state.savedAt)}` : undefined}>
    {chip.icon}{chip.label}
    {(state.status === 'signed-out' || state.status === 'other-group') && groupCard}
    {state.status === 'newer' && <button type="button" className="btn-secondary" data-testid="class-open-newer" disabled={Boolean(state.busy)}
      onClick={() => void sync.openNewer()}>Open</button>}
    {state.status === 'choose' && <button type="button" className="btn-secondary" onClick={() => sync.reopenRace()}>Choose</button>}
  </span>;
};

/** The Project pane's class card: the group and its project. A device in no group sees the way in. */
export const ClassProjectCard = ({ sync }: { sync: ClassSync }) => {
  const state = useClassState(sync);
  if (!state.session && !state.link) return <GroupCardInvite onOpen={() => void sync.openGroupCard()} />;
  return <section className="class-card" data-testid="class-space-card" aria-label="Class">
    <div className="section-title">Class</div>
    {state.session && <div className="class-card-names">
      <strong>{state.session.groupName}</strong>
      <span>{state.session.className}</span>
    </div>}
    <ClassStatusChip sync={sync} card />
    {state.link && <span className="class-card-project" data-capture-mask>{state.link.projectName}</span>}
    <div className="grid gap-2">
      {state.notice && !state.share && <p className="class-card-notice" role="status" data-testid="class-notice">{state.notice}</p>}
      <button type="button" className="btn-secondary justify-start" data-feature-id="project.group" data-testid="class-open-group-card" onClick={() => void sync.openGroupCard()}>
        <Users size={16} aria-hidden="true" /> Group card
      </button>
    </div>
  </section>;
};

/** Share link in the Show it card (components/gallery/ShowCard.tsx), for a project of the group. */
export const ClassShare = ({ sync }: { sync: ClassSync }) => {
  const { link, session, status, share, notice } = useClassState(sync);
  return link && session && status !== 'other-group' ? <>
    <button type="button" className="btn-secondary justify-start" data-testid="class-share-link" onClick={() => void sync.share()}>
      <Link2 size={16} aria-hidden="true" /> Share link
    </button>
    {share && !share.copied && <input className="class-share-url" data-testid="class-share-url" readOnly aria-label="Share link"
      value={share.url} onFocus={event => event.currentTarget.select()} />}
    {share && notice && <p className="class-card-notice" role="status" data-testid="class-notice">{notice}</p>}
  </> : null;
};

/** One dialog for every class question, so focus returns to the control that opened it whatever the steps between. */
const ClassDialog = ({ name, step, wide, onClose, children }: {
  name: string; step: string; wide: boolean; onClose: () => void; children: ReactNode;
}) => {
  const ref = useRef<HTMLElement>(null);
  useModalDialog(true, ref, onClose);
  // A new step takes the place of the control that had focus.
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.contains(document.activeElement)) {
      (dialog.querySelector<HTMLElement>('[data-autofocus]') ?? dialog).focus({ preventScroll: true });
    }
  }, [step]);
  // The first press loads the class space, which draws its own Group card button, so the focus has no way back to the old one.
  useLayoutEffect(() => () => queueMicrotask(() => {
    if (document.activeElement === document.body) document.querySelector<HTMLElement>('[data-testid="getting-started-group-card"], [data-testid="class-open-group-card"]')?.focus({ preventScroll: true });
  }), []);
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={ref} role="dialog" aria-modal="true" aria-labelledby={`class-${name}-title`} tabIndex={-1} data-testid={`class-${name}-dialog`}
      className={`modal-sheet ${wide ? 'class-view-sheet' : 'class-dialog'}`}>
      {children}
    </section>
  </div>;
};

/** The class space dialogs, mounted beside the app's other dialogs. */
export const ClassLayer = ({ sync }: { sync: ClassSync }) => {
  const state = useClassState(sync);
  const { dialog, race, view } = state;
  if (!dialog || (dialog.kind === 'race' && !race) || (dialog.kind === 'view' && !view)) return null;
  const step = dialog.kind === 'group' ? `group:${dialog.step}` : dialog.kind === 'view' ? `view:${view!.state}` : dialog.kind;
  return <ClassDialog name={dialog.kind} step={step} wide={dialog.kind === 'view' && view?.state === 'ready'} onClose={() => sync.closeDialog()}>
    {dialog.kind === 'group' ? <GroupCardStep key={step} sync={sync} state={state} dialog={dialog} />
      : dialog.kind === 'race' ? <RaceNotice sync={sync} group={state.session?.groupName ?? 'Your group'} head={race!.head} />
        : dialog.kind === 'lease' ? <LeaseNotice sync={sync} project={dialog.project} lease={dialog.lease} back={dialog.back} />
          : <ReadOnlyView sync={sync} view={view!} />}
  </ClassDialog>;
};
