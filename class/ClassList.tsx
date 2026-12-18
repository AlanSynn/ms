// The teacher's classes, newest first, archived ones last, and Create class.
import { useCallback, useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { CLASS_LIMITS, type ClassSummary } from '../shared/classProtocol';
import { errorText, formatDate, plural } from './format';
import { ActionLine, NameForm, type PageTools } from './ui';
import { useAction } from './useAction';

export const ClassList = ({ tools }: { tools: PageTools }) => {
  const { api, onError } = tools;
  const [classes, setClasses] = useState<ClassSummary[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [name, setName] = useState('');
  const { busy, message, run } = useAction(onError);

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
              {plural(summary.groupCount, 'group')}. {summary.archivedAt !== null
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
  </>;
};
