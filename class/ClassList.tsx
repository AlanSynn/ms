// The teacher's classes, newest first, archived ones last, Create class, and the
// teacher account itself, which the teacher can delete with every class in it.
import { useCallback, useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { CLASS_LIMITS, type ClassSummary, type TeacherInfo } from '../shared/classProtocol';
import { errorText, formatDate, plural } from './format';
import { ActionLine, NameForm, type PageTools } from './ui';
import { KeeperSection } from './WorkCards';
import { useAction } from './useAction';

export const ClassList = ({ tools, teacher }: { tools: PageTools; teacher: TeacherInfo }) => {
  const { api, onError } = tools;
  const [classes, setClasses] = useState<ClassSummary[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [name, setName] = useState('');
  const { busy, message, run } = useAction(onError);
  const account = useAction(onError);

  const load = useCallback(async () => {
    try {
      setClasses(await api.classes());
      setFailure(null);
    } catch (error) {
      onError(error);
      setFailure(errorText(error));
    }
  }, [api, onError]);
  useEffect(() => { void load(); }, [load]);

  const create = () => {
    const className = name.trim();
    if (!className) return;
    void run('create', async () => {
      const created = await api.createClass(className);
      setName('');
      location.hash = `class=${created.id}`;
    });
  };

  const deleteAccount = () => {
    const count = classes?.length ?? 0;
    tools.confirm({
      title: 'Delete your teacher account now?',
      // The header shows only the name, and two Google accounts can share one; the email says which account goes.
      body: <p>{count
        ? `The account ${teacher.email} and ${count === 1 ? 'its class' : `its ${count} classes`}, with every group, project, and saved version, are deleted for good, and cards and share links stop working. Choose Export projects in each class first to keep a copy.`
        : `The account ${teacher.email} is deleted for good.`} You can sign in again later to make a new account.</p>,
      action: 'Delete account',
      working: 'Deleting…',
      danger: true,
      run: () => account.run('delete', async () => {
        await api.deleteAccount();
        tools.signedOut('Your teacher account was deleted.');
      }),
    });
  };

  const ordered = [...(classes ?? [])].sort((a, b) =>
    Number(a.archivedAt !== null) - Number(b.archivedAt !== null) || b.createdAt - a.createdAt);
  const full = (classes?.length ?? 0) >= CLASS_LIMITS.classesPerTeacher;

  return <>
    <section className="section-block" aria-labelledby="classes-title" data-testid="teacher-classes">
      <h1 id="classes-title">Classes</h1>
      {failure && <><p className="action-line" data-tone="error" role="alert">{failure}</p>
        <button type="button" className="button" onClick={() => void load()}>Try again</button></>}
      {!failure && !classes && <p className="loading" role="status">Loading…</p>}
      {classes && classes.length === 0 && <p className="empty">No classes yet. Create one, then add a group for each table.</p>}
      {ordered.length > 0 && <ul className="rows">
        {ordered.map(summary => <li key={summary.id} className="row class-row" data-testid="teacher-class">
          <div className="row-main">
            <span className="title-line">
              {/* The link covers the whole row, so a finger can open the class from anywhere on it. */}
              <a className="row-title" href={`#class=${summary.id}`}>{summary.name}</a>
              {summary.archivedAt !== null && <span className="tag">Archived</span>}
            </span>
            <span className="row-meta">
              {plural(summary.groupCount, 'group')}. {summary.galleryWaiting > 0 && `${plural(summary.galleryWaiting, 'work')} for the gallery. `}{summary.archivedAt !== null
                ? `Deleted on ${formatDate(summary.deleteAfter)}.`
                : `Kept until ${formatDate(summary.deleteAfter)}.`}
            </span>
          </div>
          <ChevronRight className="icon row-go" aria-hidden="true" />
        </li>)}
      </ul>}
      <NameForm label="Class name" value={name} onChange={setName} onSubmit={create} maxLength={CLASS_LIMITS.classNameLength}
        placeholder="Period 3 science" inputDisabled={full} primary busy={busy === 'create'}
        canSubmit={busy === null && !full && Boolean(name.trim())} submit={busy === 'create' ? 'Creating…' : 'Create class'}
        hint={full ? `A teacher can have ${CLASS_LIMITS.classesPerTeacher} classes. Delete one to make another.` : undefined} />
      <ActionLine message={message} />
    </section>
    {teacher.keeper && <KeeperSection tools={tools} />}
    <section className="section-block" aria-labelledby="account-title" data-testid="teacher-account">
      <h2 id="account-title">Teacher account</h2>
      <div className="row">
        <div className="row-main">
          <strong>Delete account</strong>
          <span className="row-meta">Deletes your account and every class in it now.</span>
        </div>
        <div className="row-actions">
          <button type="button" className="button danger-text" disabled={account.busy !== null || !classes} onClick={deleteAccount}>Delete account</button>
        </div>
      </div>
      <ActionLine message={account.message} testId="teacher-account-status" />
    </section>
  </>;
};
