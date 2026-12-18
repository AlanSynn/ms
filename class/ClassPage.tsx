// One class on the teacher page: its name and deletion dates, groups and cards,
// share links, signed-in devices, and the end of term (export, archive, delete).
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CLASS_LIMITS, classDeleteAfter, type ClassDetailResponse } from '../shared/classProtocol';
import { downloadBlob } from './download';
import { errorText, formatDate, plural } from './format';
import { GroupsSection } from './GroupsSection';
import { exportClassProjects } from './projectFiles';
import { SharingSection } from './SharingSection';
import { ActionLine, type PageTools } from './ui';
import { useAction } from './useAction';
import { safeFileName } from './zip';

type SectionProps = { detail: ClassDetailResponse; tools: PageTools; reload: () => Promise<void> };

export const ClassPage = ({ classId, tools }: { classId: string; tools: PageTools }) => {
  const { api, onError } = tools;
  const [detail, setDetail] = useState<ClassDetailResponse | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setDetail(await api.classDetail(classId));
      setFailure(null);
    } catch (error) {
      onError(error);
      setFailure(errorText(error));
    }
  }, [api, classId, onError]);
  useEffect(() => {
    void load();
    // Save times move during class: look again whenever the teacher comes back to this tab.
    const onVisible = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [load]);

  if (!detail) {
    return <>
      <a className="back" href="#">All classes</a>
      {failure
        ? <section className="section-block"><p className="action-line" data-tone="error" role="alert">{failure}</p>
          <button type="button" className="button" onClick={() => void load()}>Try again</button></section>
        : <p className="loading">Loading…</p>}
    </>;
  }
  return <>
    <a className="back" href="#">All classes</a>
    <ClassHeader detail={detail} tools={tools} reload={load} />
    <GroupsSection detail={detail} tools={tools} reload={load} />
    <SharingSection detail={detail} tools={tools} reload={load} />
    <DevicesSection detail={detail} tools={tools} reload={load} />
    <EndOfTermSection detail={detail} tools={tools} reload={load} />
  </>;
};

const ClassHeader = ({ detail, tools, reload }: SectionProps) => {
  const { busy, message, run } = useAction(tools.onError);
  const summary = detail.class;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(summary.name);
  const save = (event: FormEvent) => {
    event.preventDefault();
    const className = name.trim();
    if (!className) return;
    void run('rename', async () => {
      await tools.api.patchClass(summary.id, { name: className });
      setEditing(false);
      await reload();
    });
  };
  return <section className="class-head" aria-labelledby="class-title">
    {editing
      ? <form className="inline-form" onSubmit={save}>
        <label className="field">
          <span>Class name</span>
          <input value={name} maxLength={CLASS_LIMITS.classNameLength} autoFocus onChange={event => setName(event.target.value)} />
        </label>
        <button type="submit" className="button" disabled={busy !== null || !name.trim()}>Save</button>
        <button type="button" className="button quiet" onClick={() => { setEditing(false); setName(summary.name); }}>Cancel</button>
      </form>
      : <div className="title-row">
        <h1 id="class-title">{summary.name}</h1>
        <button type="button" className="button quiet" onClick={() => setEditing(true)}>Rename</button>
      </div>}
    <p className="meta" data-testid="teacher-class-dates">
      {summary.archivedAt !== null
        ? `Archived ${formatDate(summary.archivedAt)}. Deleted on ${formatDate(summary.deleteAfter)} unless you unarchive it.`
        : `Deleted on ${formatDate(summary.deleteAfter)} at the latest, or 30 days after you archive it.`}
    </p>
    <ActionLine message={message} />
  </section>;
};

const DevicesSection = ({ detail, tools, reload }: SectionProps) => {
  const { busy, message, run } = useAction(tools.onError);
  const count = detail.groups.reduce((sum, group) => sum + group.activeSessions, 0);
  if (detail.class.archivedAt !== null) return null;
  const signOutAll = () => tools.confirm({
    title: `Sign out every device in ${detail.class.name}?`,
    body: <p>Groups sign in again with their cards. Cards keep working.</p>,
    action: 'Sign out all',
    run: () => run('sign-out', async () => {
      const ended = await tools.api.signOutClass(detail.class.id);
      await reload();
      return `Signed out ${plural(ended, 'device')}.`;
    }),
  });
  return <section className="section-block" aria-labelledby="devices-title">
    <h2 id="devices-title">Devices</h2>
    <div className="row">
      <div className="row-main">
        <strong>{count ? `${plural(count, 'device')} signed in` : 'No devices signed in'}</strong>
        <span className="row-meta">A device stays signed in for 12 hours, or 90 days when a group chose to stay signed in.</span>
      </div>
      <div className="row-actions">
        <button type="button" className="button" disabled={busy !== null || count === 0} onClick={signOutAll}>Sign out all devices</button>
      </div>
    </div>
    <ActionLine message={message} />
  </section>;
};

const EndOfTermSection = ({ detail, tools, reload }: SectionProps) => {
  const { busy, message, run } = useAction(tools.onError);
  const [progress, setProgress] = useState<string | null>(null);
  const summary = detail.class;
  const archived = summary.archivedAt !== null;
  const saved = detail.groups.reduce((sum, group) => sum + group.projects.filter(project => project.head).length, 0);

  const exportAll = () => run('export', async () => {
    try {
      const { zip, count } = await exportClassProjects(tools.api, detail, (done, total) => setProgress(`Exporting ${done} of ${total}…`));
      downloadBlob(zip, `${safeFileName(summary.name, 'Class')} projects.zip`);
      return `Exported ${plural(count, 'project')}.`;
    } finally {
      setProgress(null);
    }
  });
  const archive = () => tools.confirm({
    title: `Archive ${summary.name}?`,
    body: <p>Every device is signed out, cards and share links stop working, and the class is deleted
      on {formatDate(classDeleteAfter(summary.createdAt, Date.now()))} unless you unarchive it before then.</p>,
    action: 'Archive class',
    run: () => run('archive', async () => {
      await tools.api.patchClass(summary.id, { archived: true });
      await reload();
    }),
  });
  const unarchive = () => run('archive', async () => {
    await tools.api.patchClass(summary.id, { archived: false });
    await reload();
    return 'Unarchived. Cards work again.';
  });
  const remove = () => tools.confirm({
    title: `Delete ${summary.name} now?`,
    body: <p>Its {plural(detail.groups.length, 'group')}, their {plural(saved, 'project')}, and every saved version are deleted for good. Export projects first to keep a copy.</p>,
    action: 'Delete class',
    danger: true,
    run: () => run('delete', async () => {
      await tools.api.deleteClass(summary.id);
      location.hash = '';
    }),
  });

  return <section className="section-block" aria-labelledby="term-title" data-testid="teacher-end-of-term">
    <h2 id="term-title">End of term</h2>
    <div className="row">
      <div className="row-main">
        <strong>Export projects</strong>
        <span className="row-meta">Each group's newest version as a .motioncraft file, in one zip. Open Project opens them in MotionCraft.</span>
      </div>
      <div className="row-actions">
        <button type="button" className="button primary" disabled={busy !== null || saved === 0} onClick={() => void exportAll()}>
          {busy === 'export' ? progress ?? 'Exporting…' : 'Export projects'}
        </button>
      </div>
    </div>
    <div className="row">
      <div className="row-main">
        <strong>{archived ? 'Unarchive class' : 'Archive class'}</strong>
        <span className="row-meta">{archived ? 'Cards work again, and the class keeps its 13-month limit.' : 'Signs out every device and deletes the class after 30 days.'}</span>
      </div>
      <div className="row-actions">
        <button type="button" className="button" disabled={busy !== null} onClick={archived ? () => void unarchive() : archive}>
          {archived ? 'Unarchive' : 'Archive'}
        </button>
      </div>
    </div>
    <div className="row">
      <div className="row-main">
        <strong>Delete class</strong>
        <span className="row-meta">Deletes every group, project, and version now.</span>
      </div>
      <div className="row-actions">
        <button type="button" className="button danger-text" disabled={busy !== null} onClick={remove}>Delete class</button>
      </div>
    </div>
    <ActionLine message={message} testId="teacher-term-status" />
  </section>;
};
