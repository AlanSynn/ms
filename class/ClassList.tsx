// The teacher's classes, newest first, archived ones last, and Create class.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CLASS_LIMITS, type ClassSummary } from '../shared/classProtocol';
import { errorText, formatDate, plural } from './format';
import { ActionLine, type PageTools } from './ui';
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

  const create = (event: FormEvent) => {
    event.preventDefault();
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
      {!failure && !classes && <p className="loading">Loading…</p>}
      {classes && classes.length === 0 && <p className="empty">No classes yet. Create one, then add a group for each table.</p>}
      {ordered.length > 0 && <ul className="rows">
        {ordered.map(summary => <li key={summary.id} className="row" data-testid="teacher-class">
          <div className="row-main">
            <a className="row-title" href={`#class=${summary.id}`}>{summary.name}</a>
            <span className="row-meta">
              {plural(summary.groupCount, 'group')}. {summary.archivedAt !== null
                ? `Archived. Deleted on ${formatDate(summary.deleteAfter)}.`
                : `Kept until ${formatDate(summary.deleteAfter)}.`}
            </span>
          </div>
        </li>)}
      </ul>}
      <form className="inline-form" onSubmit={create}>
        <label className="field">
          <span>Class name</span>
          <input value={name} maxLength={CLASS_LIMITS.classNameLength} placeholder="Period 3 science" disabled={full}
            onChange={event => setName(event.target.value)} />
          {full && <span className="hint">A teacher can have {CLASS_LIMITS.classesPerTeacher} classes. Delete one to make another.</span>}
        </label>
        <button type="submit" className="button primary" disabled={busy !== null || full || !name.trim()}>
          {busy === 'create' ? 'Creating…' : 'Create class'}
        </button>
      </form>
      <ActionLine message={message} />
    </section>
  </>;
};
