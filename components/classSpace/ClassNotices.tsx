// What the class space tells a group about other devices (DESIGN.md "Class
// space"): a save that lost the race, someone else editing, and a project opened
// read-only. The safest action comes first and none is primary.
import { part } from "../ui/part";
import { Check, Clock3, Copy, Pencil, Users } from 'lucide-react';
import { DEVICE_KIND_LABELS, type LeaseInfo, type ProjectSummary } from '../../shared/classProtocol';
import type { ClassSync } from '../../runtime/classSpace/classSync';
import { savedWhere, type ClassView } from '../../runtime/classSpace/classSyncModel';

const EarlierVersionPreview = part(async () => (await import('../stages/project/EarlierVersionPreview')).EarlierVersionPreview,
  { waiting: () => <p role="status">Opening…</p> });

export const RaceNotice = ({ sync, group, head }: { sync: ClassSync; group: string; head: ProjectSummary }) => <div className="class-dialog-body">
  <h3 id="class-race-title" tabIndex={-1} data-autofocus>{head.head?.restored ? 'Your teacher restored an earlier version' : `${group} saved on ${savedWhere(head)}`}</h3>
  <p>Nothing was lost. Your work is kept as its own version.</p>
  <div className="grid gap-2">
    <button type="button" className="btn-secondary class-choice" data-testid="class-use-latest" onClick={() => void sync.useLatest()}>
      <Users size={16} aria-hidden="true" /><strong>Use the group&apos;s latest</strong><span>Yours stays in Earlier versions, under Browser storage.</span>
    </button>
    <button type="button" className="btn-secondary class-choice" data-testid="class-keep-mine" onClick={() => void sync.keepMine()}>
      <Check size={16} aria-hidden="true" /><strong>Keep mine</strong><span>The whole group gets yours.</span>
    </button>
    <button type="button" className="btn-secondary class-choice" data-testid="class-decide-later" onClick={() => sync.closeDialog()}>
      <Clock3 size={16} aria-hidden="true" /><strong>Decide later</strong><span>Until then, your changes stay on this computer.</span>
    </button>
  </div>
</div>;

export const LeaseNotice = ({ sync, project, lease, back }: { sync: ClassSync; project: ProjectSummary; lease: LeaseInfo; back: boolean }) => <div className="class-dialog-body">
  <h3 id="class-lease-title" tabIndex={-1} data-autofocus>Editing on {DEVICE_KIND_LABELS[lease.deviceKind]}</h3>
  <p>Someone in your group has <span data-capture-mask>{project.name}</span> open.</p>
  <div className="grid gap-2">
    {project.head && <button type="button" className="btn-secondary justify-start" data-testid="class-view-only" onClick={() => void sync.viewProject(project)}>View only</button>}
    {project.head && <button type="button" className="btn-secondary justify-start" data-testid="class-make-copy" onClick={() => void sync.copyProject(project)}>Make a copy</button>}
    <button type="button" className="btn-secondary class-choice" data-testid="class-edit-anyway" onClick={() => void sync.openProject(project, true)}>
      <Pencil size={16} aria-hidden="true" /><strong>Edit anyway</strong><span>When both change it, your group chooses one version.</span>
    </button>
    <button type="button" className="btn-secondary justify-start" onClick={() => sync.closeDialog()}>{back ? 'Back' : 'Cancel'}</button>
  </div>
</div>;

/** A share link's project, a group's latest while someone else edits, or a saved version for its teacher. */
export const ReadOnlyView = ({ sync, view }: { sync: ClassSync; view: ClassView }) => {
  const close = () => sync.closeDialog();
  if (view.state !== 'ready') {
    return <div className="class-dialog-body">
      <div className="flex items-start justify-between gap-4">
        <h3 id="class-view-title" tabIndex={-1} data-autofocus>View only</h3>
        <button type="button" className="btn-secondary" onClick={close}>Close</button>
      </div>
      {view.state === 'loading' ? <p role="status">Opening…</p> : <p className="class-field-error" role="alert" data-testid="class-view-error">{view.message}</p>}
      {view.state === 'failed' && view.action === 'card' && <button type="button" className="btn-secondary justify-start" onClick={() => void sync.openGroupCard()}>
        <Users size={16} aria-hidden="true" /> Group card
      </button>}
      {/* The teacher page sits beside the app (docs/class-space.md, "Architecture"). */}
      {view.state === 'failed' && view.action === 'teacher' && <a className="btn-secondary justify-start" href="../class/">Class space page</a>}
    </div>;
  }
  return <>
    <h3 id="class-view-title" className="sr-only">{view.title}</h3>
    <EarlierVersionPreview
      preview={{ project: view.project, entry: { id: view.versionId, createdAt: view.createdAt, name: view.detail, description: '' } }}
      onRestore={() => void sync.copyView()}
      onBack={close}
      labels={{ heading: view.title, action: 'Make a copy', actionTitle: 'Make a copy to edit. Current work will be kept.', actionIcon: <Copy size={14} aria-hidden="true" />, back: 'Close' }}
    />
  </>;
};
