// The Group card dialog's steps (docs/class-space.md, "Lesson links"): which
// group this is, a card's code, and what the group does next.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, LogOut, Plus, RotateCcw, Upload, Users } from 'lucide-react';
import type { ProjectSummary } from '../../shared/classProtocol';
import type { ClassSync } from '../../runtime/classSpace/classSync';
import { classChoices, savedProjects, savedWhere, type ClassChoice, type ClassDialog, type ClassSyncState } from '../../runtime/classSpace/classSyncModel';
import { backupTime, savedTime } from './classTime';

/** Uppercase, card characters only, shown as two groups of four. */
const typedCode = (value: string) => {
  const compact = value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 8);
  return compact.length > 4 ? `${compact.slice(0, 4)}-${compact.slice(4)}` : compact;
};
const savedOn = (project: ProjectSummary) => project.head ? `Saved ${savedTime(project.head.savedAt)} on ${savedWhere(project)}` : '';

/** The title takes focus when a step opens, so that no choice is made for the student. */
const Head = ({ sync, title, detail, focus = true }: { sync: ClassSync; title: string; detail?: string; focus?: boolean }) =>
  <div className="flex items-start justify-between gap-4">
    <div className="class-dialog-names">
      <h3 id="class-group-title" tabIndex={focus ? -1 : undefined} data-autofocus={focus || undefined}>{title}</h3>
      {detail && <span className="class-dialog-detail">{detail}</span>}
    </div>
    <button type="button" className="btn-secondary" onClick={() => sync.closeDialog()}>Close</button>
  </div>;

const Checking = ({ sync, state }: { sync: ClassSync; state: ClassSyncState }) => <div className="class-dialog-body">
  <Head sync={sync} title="Group card" />
  {state.notice ? <>
    <p role="alert">{state.connection === 'lost' ? "Can't reach the class." : state.notice}</p>
    <button type="button" className="btn-secondary justify-start" data-testid="class-try-again" onClick={() => void sync.openGroupCard()}>Try again</button>
  </> : <p role="status">Checking this device&apos;s group…</p>}
</div>;

/** A group link met a device that is already in a group. Neither answer is preselected. */
const WhichCard = ({ sync, state }: { sync: ClassSync; state: ClassSyncState }) => {
  const group = state.session?.groupName ?? '';
  return <div className="class-dialog-body">
    <Head sync={sync} title={`This device is in ${group}`} detail={state.session?.className} />
    {state.notice && <p role="alert">{state.notice}</p>}
    <div className="grid gap-2">
      <button type="button" className="btn-secondary class-choice" data-testid="class-continue-group" onClick={() => void sync.continueAsGroup()}>
        <Users size={16} aria-hidden="true" /><strong>Continue as {group}</strong>
      </button>
      <button type="button" className="btn-secondary class-choice" data-testid="class-other-card" onClick={() => sync.useAnotherCard()}>
        <Plus size={16} aria-hidden="true" /><strong>Use another card</strong>
      </button>
    </div>
  </div>;
};

const CardCode = ({ sync, dialog }: { sync: ClassSync; dialog: { code: string; error?: string; busy?: boolean } }) => {
  // A failed join keeps what was typed; opening this step again starts fresh.
  const [code, setCode] = useState(() => typedCode(dialog.code));
  const [remember, setRemember] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  // Join took the focus and was off for a moment.
  useLayoutEffect(() => { if (dialog.error) field.current?.focus(); }, [dialog.error]);
  return <form className="class-dialog-body" onSubmit={event => { event.preventDefault(); void sync.join(code, remember); }}>
    <Head sync={sync} title="Group card" focus={false} />
    <label className="class-field">
      <span>Code</span>
      <input ref={field} className="class-code-input" data-testid="class-code-input" data-autofocus value={code} placeholder="ABCD-EFGH"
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
  </form>;
};

type ChoiceView = { testId: string; icon: ReactNode; label: ReactNode; detail?: string; projectId?: string; run: () => void };
const choiceView = (sync: ClassSync, group: string, projects: readonly ProjectSummary[], choice: ClassChoice): ChoiceView => {
  switch (choice.kind) {
    case 'save': return {
      testId: 'class-save-current', icon: <Upload size={16} aria-hidden="true" />, label: <>Save current work to {group}</>,
      run: () => void sync.saveCurrentToGroup(),
    };
    case 'continue': return {
      testId: 'class-project-option', projectId: choice.project.id, icon: <ArrowRight size={16} aria-hidden="true" />,
      label: <>Continue <span data-capture-mask>{choice.project.name}</span></>, detail: savedOn(choice.project),
      run: () => void sync.openProject(choice.project),
    };
    case 'start': return {
      testId: 'class-start', icon: <Plus size={16} aria-hidden="true" />, label: !choice.lesson ? 'Choose a start'
        : `Start ${savedProjects(projects).some(project => project.name === choice.lesson!.label) ? 'another ' : ''}${choice.lesson.label}`,
      run: () => void sync.startLesson(choice.lesson),
    };
    case 'recover': return {
      testId: 'class-recover', icon: <RotateCcw size={16} aria-hidden="true" />,
      label: <>Recover <span data-capture-mask>{choice.name}</span></>, detail: `Browser backup, ${backupTime(choice.backedUpAt)}`,
      run: () => sync.recoverBackup(),
    };
  }
};

/** What the group does next: the first choice is the primary one (classSyncModel.ts, classChoices). */
const Choose = ({ sync, state }: { sync: ClassSync; state: ClassSyncState }) => {
  if (!state.session) return null;
  const { groupName, className } = state.session;
  const others = savedProjects(state.projects).slice(1);
  const busy = Boolean(state.busy);
  return <div className="class-dialog-body">
    <Head sync={sync} title={groupName} detail={className} />
    {state.notice && <p role="alert" data-testid="class-dialog-notice">{state.notice}</p>}
    <div className="grid gap-2" data-testid="class-choices">
      {classChoices(state.projects, state.offer).map((choice, index) => {
        const view = choiceView(sync, groupName, state.projects, choice);
        return <button key={choice.kind} type="button" className={`${index ? 'btn-secondary' : 'btn-primary'} class-choice`} disabled={busy}
          data-testid={view.testId} data-project-id={view.projectId} onClick={view.run}>
          {view.icon}<strong>{view.label}</strong>{view.detail && <span>{view.detail}</span>}
        </button>;
      })}
    </div>
    {others.length > 0 && <section className="class-project-list" aria-labelledby="class-other-projects" data-testid="class-project-list">
      <h4 id="class-other-projects">Other projects</h4>
      {others.map(project => <button key={project.id} type="button" className="class-project-option" data-testid="class-project-option"
        data-project-id={project.id} disabled={busy} onClick={() => void sync.openProject(project)}>
        <strong data-capture-mask>{project.name}</strong>
        <span>{savedOn(project)}</span>
      </button>)}
    </section>}
    {state.busy && <p className="class-dialog-detail" role="status">{state.busy}</p>}
    <div className="class-dialog-foot">
      <button type="button" className="btn-secondary" data-testid="class-switch-card" disabled={busy} onClick={() => sync.useAnotherCard()}>
        <Users size={16} aria-hidden="true" /> Use another card
      </button>
      <button type="button" className="btn-secondary" data-testid="class-leave" disabled={busy} onClick={() => void sync.leave()}>
        <LogOut size={16} aria-hidden="true" /> Leave group on this device
      </button>
    </div>
  </div>;
};

export const GroupCardStep = ({ sync, state, dialog }: { sync: ClassSync; state: ClassSyncState; dialog: Extract<ClassDialog, { kind: 'group' }> }) => {
  switch (dialog.step) {
    case 'checking': return <Checking sync={sync} state={state} />;
    case 'card': return <WhichCard sync={sync} state={state} />;
    case 'code': return <CardCode sync={sync} dialog={dialog} />;
    case 'choose': return <Choose sync={sync} state={state} />;
  }
};
