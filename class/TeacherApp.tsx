// The class space teacher page (docs/class-space.md "How a class uses it";
// DESIGN.md "Teacher page"): sign in with Google, then classes, groups and their
// cards, projects and versions, share links, and the end of term. It loads
// nothing from another site: sign-in is a redirect through the Worker.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { classApiBase, type TeacherInfo } from '../shared/classProtocol';
import { ClassList } from './ClassList';
import { ClassPage } from './ClassPage';
import { ConfirmDialog, type ConfirmRequest } from './ConfirmDialog';
import { errorText } from './format';
import { ClassApiError, createTeacherApi } from './teacherApi';
import type { PageTools } from './ui';
import type { OnError } from './useAction';

/** The Worker sends `?signin=<reason>` back when Google sign-in does not finish. */
const SIGNIN_MESSAGES: Record<string, string> = {
  cancelled: 'Sign-in was cancelled.',
  expired: 'Sign-in took too long. Try again.',
  rejected: 'Google did not confirm the sign-in. Try again.',
  unavailable: 'Google could not be reached. Try again in a minute.',
  'not-allowed': 'This Google account is not on the teacher list.',
};

const pageBase = import.meta.env.BASE_URL;
const readClassId = () => new URLSearchParams(location.hash.slice(1)).get('class');

export const TeacherApp = () => {
  const api = useMemo(() => createTeacherApi(classApiBase(pageBase)), []);
  const siteUrl = useMemo(() => new URL(pageBase.replace(/class\/$/, ''), location.origin).href, []);
  const [teacher, setTeacher] = useState<TeacherInfo | null | undefined>(undefined);
  const [loadFailure, setLoadFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(() => {
    const reason = new URLSearchParams(location.search).get('signin');
    return reason === null ? null : SIGNIN_MESSAGES[reason] ?? SIGNIN_MESSAGES.rejected;
  });
  const [classId, setClassId] = useState(readClassId);
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    // Show a sign-in result once; a reload or a shared address must not repeat it.
    if (new URLSearchParams(location.search).has('signin')) history.replaceState(history.state, '', `${location.pathname}${location.hash}`);
    const onHash = () => {
      setClassId(readClassId());
      setNotice(null);
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const loadTeacher = useCallback(async () => {
    setLoadFailure(null);
    try {
      setTeacher(await api.me());
    } catch (error) {
      setLoadFailure(errorText(error));
    }
  }, [api]);
  useEffect(() => { void loadTeacher(); }, [loadTeacher]);

  const onError = useCallback<OnError>(error => {
    if (error instanceof ClassApiError && error.status === 401) {
      setTeacher(null);
      setNotice('Your sign-in ended. Sign in again.');
    }
  }, []);
  const tools = useMemo<PageTools>(() => ({ api, siteUrl, onError, confirm: setRequest }), [api, siteUrl, onError]);

  const signOut = async () => {
    try {
      await api.logout();
      setTeacher(null);
      setNotice('Signed out.');
    } catch (error) {
      setNotice(`Could not sign out. ${errorText(error)}`);
    }
  };
  const confirm = async () => {
    if (!request) return;
    setConfirming(true);
    try {
      await request.run();
    } finally {
      setConfirming(false);
      setRequest(null);
    }
  };

  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="site-header">
      <div className="inner header-inner">
        <a className="brand" href="../"><img src="../landing/icon.png" alt="" width="32" height="32" />MotionCraft</a>
        <nav className="site-nav" aria-label="MotionCraft">
          <a href="../app/">Open MotionCraft</a>
        </nav>
        {teacher && <div className="teacher" data-testid="teacher-signed-in">
          <span className="teacher-name" title={teacher.email}>{teacher.name || teacher.email}</span>
          <button type="button" className="button" onClick={() => void signOut()}>Sign out</button>
        </div>}
      </div>
    </header>
    <main id="main" className="inner page" tabIndex={-1}>
      {notice && <p className="notice" role="status" data-testid="teacher-notice">{notice}</p>}
      {teacher === undefined
        ? loadFailure
          ? <section className="section-block">
            <h1>Class space</h1>
            <p className="action-line" data-tone="error" role="alert">{loadFailure}</p>
            <button type="button" className="button" onClick={() => void loadTeacher()}>Try again</button>
          </section>
          : <p className="loading">Loading…</p>
        : teacher === null
          ? <section className="section-block sign-in" aria-labelledby="sign-in-title">
            <h1 id="sign-in-title">Class space</h1>
            <p className="lead">Make a group card for each table, so a group can continue one project on any device.</p>
            <a className="button primary" href={api.loginUrl(`${location.pathname}${location.hash}`)} data-testid="teacher-sign-in">Sign in with Google</a>
            <p className="hint">Use the Google account on the teacher list.</p>
          </section>
          : classId
            ? <ClassPage key={classId} classId={classId} tools={tools} />
            : <ClassList tools={tools} />}
    </main>
    <footer className="site-footer">
      <div className="inner footer-inner">
        <p>Projects can hold drawings and photos of students. Export and delete a class when the term ends.</p>
        <a href="../#privacy">Privacy</a>
      </div>
    </footer>
    <ConfirmDialog request={request} busy={confirming} onCancel={() => setRequest(null)} onConfirm={() => void confirm()} />
  </>;
};
