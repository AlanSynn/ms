// The class space teacher page (docs/class-space.md "How a class uses it";
// DESIGN.md "Teacher page"): sign in with Google, then classes, groups and their
// cards, projects and versions, share links, and the end of term. It loads
// nothing from another site: sign-in is a redirect through the Worker.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { classApiBase, type TeacherInfo } from '../shared/classProtocol';
import { ClassList } from './ClassList';
import { ClassPage } from './ClassPage';
import { ConfirmDialog, type ConfirmRequest } from './ConfirmDialog';
import { errorText } from './format';
import { ClassApiError, createTeacherApi } from './teacherApi';
import type { PageTools } from './ui';
import type { OnError } from './useAction';

/** A line above the page's content: neutral news, a blocker with its next step beside it, or an error. */
type Notice = { text: string; tone: 'neutral' | 'blocker' | 'error' };

/** The Worker sends `?signin=<reason>` back when Google sign-in does not finish; the Sign in button sits right below. */
const SIGNIN_NOTICES: Record<string, Notice> = {
  cancelled: { text: 'Sign-in was cancelled.', tone: 'neutral' },
  expired: { text: 'Sign-in took too long. Try again.', tone: 'blocker' },
  rejected: { text: 'Google did not confirm the sign-in. Try again.', tone: 'blocker' },
  unavailable: { text: 'Google could not be reached. Try again in a minute.', tone: 'blocker' },
  terms: { text: 'The teacher terms changed. Read them, then sign in again.', tone: 'blocker' },
  suspended: { text: 'This teacher account is suspended: it cannot sign in, and its group cards and share links do not work.', tone: 'blocker' },
};

const pageBase = import.meta.env.BASE_URL;
// A study reuses this same bundle and API base. Only its navigation and lesson preview differ.
const { study, photo, description, prompt } = document.body.dataset;
const root = study ? '../../../' : '../';
const lessonPage = study === 'studio' ? 'teach.html' : 'teachers.html';
const home = study === 'studio' ? root + 'studio/' : study ? `${root}studies/${study}/` : root;
const readClassId = () => new URLSearchParams(location.hash.slice(1)).get('class');

export const TeacherApp = () => {
  const api = useMemo(() => createTeacherApi(classApiBase(pageBase)), []);
  const siteUrl = useMemo(() => new URL(pageBase.replace(/class\/$/, ''), location.origin).href, []);
  const [teacher, setTeacher] = useState<TeacherInfo | null | undefined>(undefined);
  const [loadFailure, setLoadFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(() => {
    const reason = new URLSearchParams(location.search).get('signin');
    return reason === null ? null : SIGNIN_NOTICES[reason] ?? SIGNIN_NOTICES.rejected;
  });
  const [classId, setClassId] = useState(readClassId);
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const [confirming, setConfirming] = useState(false);
  const confirmFrom = useRef<HTMLElement | null>(null);
  const noticeRef = useRef<HTMLParagraphElement | null>(null);
  const [focusNotice, setFocusNotice] = useState(false);

  useEffect(() => {
    // Show a sign-in result once; a reload or a shared address must not repeat it.
    if (new URLSearchParams(location.search).has('signin')) history.replaceState(history.state, '', `${location.pathname}${location.hash}`);
    const onHash = () => {
      setClassId(readClassId());
      setNotice(null);
      window.scrollTo(0, 0);
      // The link or button that changed the view is about to go; start the next Tab at the new view.
      document.getElementById('main')?.focus({ preventScroll: true });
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
      setNotice({ text: 'Your sign-in ended. Sign in again.', tone: 'blocker' });
      setFocusNotice(true);
    }
  }, []);
  const askConfirm = useCallback((next: ConfirmRequest) => {
    const active = document.activeElement;
    confirmFrom.current = active instanceof HTMLElement ? active.closest('section') : null;
    setRequest(next);
  }, []);
  const signedOut = useCallback((text: string) => {
    setTeacher(null);
    setNotice({ text, tone: 'neutral' });
    setFocusNotice(true);
    if (location.hash) history.replaceState(history.state, '', location.pathname);
  }, []);
  const tools = useMemo<PageTools>(() => ({ api, siteUrl, onError, confirm: askConfirm, signedOut }), [api, siteUrl, onError, askConfirm, signedOut]);

  // Signing out removes the button that did it; focus moves to the notice that says what happened,
  // so a screen reader reads it and the next Tab reaches Sign in with Google.
  useEffect(() => {
    if (!focusNotice || teacher !== null) return;
    setFocusNotice(false);
    noticeRef.current?.focus({ preventScroll: true });
  }, [focusNotice, teacher]);

  useEffect(() => {
    if (request) return;
    const section = confirmFrom.current;
    confirmFrom.current = null;
    if (!section) return;
    // The dialog hands focus back to the button that opened it. When the action removed that button
    // (Delete group, Revoke), focus goes to the heading of its section, or of the page if that went too.
    queueMicrotask(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const heading = (section.isConnected ? section : document.getElementById('main'))?.querySelector<HTMLElement>('h1, h2');
      if (!heading) return;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    });
  }, [request]);

  const signOut = async () => {
    try {
      await api.logout();
      signedOut('Signed out.');
    } catch (error) {
      setNotice({ text: `Could not sign out. ${errorText(error)}`, tone: 'error' });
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

  // Signed out, a sign-in result sits beside the Sign in button it is about; otherwise it heads the page.
  const noticeLine = notice && <p className="notice" role="status" tabIndex={-1} ref={noticeRef} data-tone={notice.tone} data-testid="teacher-notice">{notice.text}</p>;

  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="site-header">
      <div className="inner header-inner">
        <a className="brand" href={home}><img src={`${root}landing/icon.png`} alt="" width="32" height="32" />MotionCraft</a>
        <nav className="site-nav" aria-label="MotionCraft">
          {study && <a href={`${home}${lessonPage}`}>Plan a lesson</a>}
          <a href={`${root}app/`}>Open MotionCraft</a>
        </nav>
        {teacher && <div className="teacher" data-testid="teacher-signed-in">
          <span className="teacher-name" title={teacher.email}>{teacher.name || teacher.email}</span>
          <button type="button" className="button" onClick={() => void signOut()}>Sign out</button>
        </div>}
      </div>
    </header>
    <main id="main" className="inner page" tabIndex={-1}>
      {teacher && noticeLine}
      {teacher === undefined
        ? loadFailure
          ? <section className="section-block">
            <h1>Class space</h1>
            <p className="action-line" data-tone="error" role="alert">{loadFailure}</p>
            <button type="button" className="button" onClick={() => void loadTeacher()}>Try again</button>
          </section>
          : <p className="loading" role="status">Loading…</p>
        : teacher === null
          ? <><section className="section-block sign-in" aria-labelledby="sign-in-title">
            <h1 id="sign-in-title">Class space</h1>
            <p className="lead">Make a group card for each table, so a group can continue one project on any device.</p>
            {noticeLine}
            <a className="button primary" href={api.loginUrl(`${location.pathname}${location.hash}`)} data-testid="teacher-sign-in">Sign in with Google</a>
            <p className="hint" data-testid="teacher-sign-in-terms">Your first sign-in makes your teacher account. By signing in, you agree to
              the <a href="terms/">teacher terms</a>. The <a href="privacy/">privacy notice</a> says what a class space keeps.</p>
          </section>
          {study && <aside className="lesson-preview">
            <a href={`${home}${lessonPage}`}>
              <img src={`${root}landing/images/${photo}`} alt={description} />
              <strong>{prompt}</strong>
              <span>Plan a lesson →</span>
            </a>
          </aside>}</>
          : classId
            ? <ClassPage key={classId} classId={classId} tools={tools} />
            : <ClassList tools={tools} teacher={teacher} />}
    </main>
    <footer className="site-footer">
      <div className="inner footer-inner">
        <p>Projects can hold drawings and photos of students. Export and delete a class when the term ends.</p>
        <nav className="footer-links" aria-label="Terms and privacy">
          <a href="terms/">Teacher terms</a>
          <a href="privacy/">Privacy notice</a>
          <a href="schools/">For schools</a>
        </nav>
      </div>
    </footer>
    <ConfirmDialog request={request} busy={confirming} onCancel={() => setRequest(null)} onConfirm={() => void confirm()} />
  </>;
};
