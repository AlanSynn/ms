// Today's lesson (docs/class-space.md, "Teacher page"): the teacher chooses a ready lesson and has its address for the
// board, its link and its pages. A group's card says which group it is, so the address says only what to start. Start
// cards hold both, for a class that scans instead.
import { ChevronRight } from 'lucide-react';
import { useId, useState } from 'react';
import { appLink, asTyped, goPath } from '../landing/lessons/address';
import { asksForCard, READY_LESSONS, startTitle, type ReadyLesson } from '../landing/lessons/lessons';
import type { ClassDetailResponse } from '../shared/classProtocol';
import { CLASSROOM_ASSESSMENT_BUNDLES } from '../utils/classroomContent';
import { isMechanismTypeEnabled } from '../utils/mechanismTemplates';
import { CLASSROOM_LESSONS } from '../utils/project';
import { groupCardsFile, printableCards } from './cardsPdf';
import { downloadBlob } from './download';
import { plural } from './format';
import { QrDialog } from './QrDialog';
import { ActionLine, type PageTools } from './ui';
import { useAction } from './useAction';
import { safeFileName } from './zip';

const STUDENTS_CHOOSE = 'Students choose';
const GUIDES = CLASSROOM_LESSONS.filter(lesson => isMechanismTypeEnabled(lesson.mechanismType));
/** A link that names no set asks the usual questions. */
const QUESTIONS = Object.values(CLASSROOM_ASSESSMENT_BUNDLES).map(({ key, label }) => ({ key: key === 'default' ? '' : key, label }));

type OwnChoice = { guide?: string; questions?: string };

export const TodaySection = ({ detail, tools }: { detail: ClassDetailResponse; tools: PageTools }) => {
  const { busy, message, run, setMessage } = useAction(tools.onError);
  const [lesson, setLesson] = useState<ReadyLesson | undefined>(READY_LESSONS[0]);
  const [classIndex, setClassIndex] = useState(0);
  const [own, setOwn] = useState<OwnChoice>({});
  const [showingQr, setShowingQr] = useState(false);
  const id = useId();
  const { name: className, archivedAt } = detail.class;
  if (archivedAt !== null) return null;

  const start = lesson?.starts[classIndex];
  const { guide: lessonGuide = '', questions: lessonQuestions = '', word, cardless = false } = start ?? {};
  const { guide: guideId = lessonGuide, questions = lessonQuestions } = own;
  const guide = GUIDES.find(item => item.id === guideId);
  const changed = guideId !== lessonGuide || questions !== lessonQuestions;
  // Only a lesson as it stands has a short address.
  const board = word !== undefined && !changed;
  const link = board ? tools.siteUrl + goPath(word, !cardless) : appLink(tools.siteUrl, { guide: guideId, questions }, !cardless);
  const { cards, missing } = printableCards(detail.groups);
  const startCards = guide !== undefined && !cardless && cards.length > 0;

  const choose = (item: ReadyLesson | undefined, index = 0) => { setLesson(item); setClassIndex(index); setOwn({}); setMessage(null); };
  const change = (choice: OwnChoice) => { setOwn({ ...own, ...choice }); setMessage(null); };
  const copy = () => run('copy', async () => {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      document.querySelector<HTMLInputElement>(`#${CSS.escape(`${id}-link`)}`)?.select();
      return 'The browser did not copy it. The link is selected: copy it with the keyboard.';
    }
    return 'Link copied.';
  });
  const printStartCards = () => run('print', async () => {
    const title = `${className} start cards: ${guide!.label}`;
    downloadBlob(await groupCardsFile({ className, siteUrl: tools.siteUrl, groups: cards, title, start: { lesson: guideId, assessment: questions, label: guide!.label } }),
      `${safeFileName(className, 'Class')} ${guide!.label} start cards.pdf`);
    return missing ? `Printed ${plural(cards.length, 'card')}. ${plural(missing, 'group')} need a new card first.` : undefined;
  }, 'Could not make the cards.');

  return <section className="section-block" aria-labelledby="today-title" data-testid="teacher-today">
    <h2 id="today-title">Today's lesson</h2>
    <div className="today">
      <fieldset className="lessons" aria-labelledby="today-title">
        {[...READY_LESSONS, undefined].map(item => <label key={item?.id ?? ''} className="lesson-row">
          <input type="radio" name={`${id}-lesson`} checked={item === lesson} onChange={() => choose(item)} />
          <strong>{item?.title ?? STUDENTS_CHOOSE}</strong>
          <span className="row-meta">{item ? `${item.time}. ${item.kit}.` : 'A guide, or their own project.'}</span>
        </label>)}
      </fieldset>
      <div className="chosen" role="group" aria-label={lesson?.title ?? STUDENTS_CHOOSE}>
        {lesson && <p>{lesson.does}</p>}
        {lesson && lesson.starts.length > 1 && <div className="field">
          <label className="field-label" htmlFor={`${id}-class`}>Today</label>
          <select id={`${id}-class`} value={classIndex} onChange={event => choose(lesson, Number(event.target.value))}>
            {lesson.starts.map(({ title }, index) => <option key={title} value={index}>{title}</option>)}
          </select>
        </div>}
        <div className="field">
          <label className="field-label" htmlFor={`${id}-link`}>{board ? 'Address for the board' : 'Link for the class'}</label>
          <input id={`${id}-link`} readOnly value={board ? asTyped(link) : link} className={board ? 'board-address' : undefined} aria-describedby={`${id}-hint`}
            onFocus={event => event.target.select()} data-testid="teacher-today-link" />
        </div>
        <div className="row-actions">
          <button type="button" className="button primary" disabled={busy !== null} onClick={() => void copy()}>Copy link</button>
          <button type="button" className="button" onClick={() => setShowingQr(true)}>Show QR code</button>
          {lesson && <a className="button" href={`${tools.siteUrl}lessons/${lesson.id}/${asksForCard(lesson) ? '#card' : ''}`} target="_blank" rel="noopener">Print pages</a>}
          <a className="button" href={`https://classroom.google.com/share?url=${encodeURIComponent(link)}`} target="_blank" rel="noopener noreferrer">Share to Google Classroom</a>
          {startCards && <button type="button" className="button" disabled={busy !== null} aria-busy={busy === 'print' || undefined}
            onClick={() => void printStartCards()}>{busy === 'print' ? 'Making cards…' : 'Print start cards'}</button>}
        </div>
        <ActionLine message={message} testId="teacher-today-status" />
        <p className="hint" id={`${id}-hint`}>{cardless
          ? `Opens ${guide?.label ?? 'the app'} without asking for a group card. A group uses its card to save.`
          : `Each group signs in with its card, then ${guide ? `starts ${guide.label}` : 'chooses a guide'} or continues its project.`}{
          startCards && ' With a start card, one scan does both.'}</p>
        <details className="own-start">
          <summary><ChevronRight className="icon" aria-hidden="true" />Change start or questions</summary>
          <div className="field">
            <label className="field-label" htmlFor={`${id}-guide`}>Start</label>
            <select id={`${id}-guide`} value={guideId} onChange={event => change({ guide: event.target.value })}>
              <option value="">{STUDENTS_CHOOSE}</option>
              {GUIDES.map(({ id: value, label }) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div className="field">
            <label className="field-label" htmlFor={`${id}-questions`}>Questions</label>
            <select id={`${id}-questions`} value={questions} onChange={event => change({ questions: event.target.value })}>
              {QUESTIONS.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
            </select>
          </div>
          {lesson && changed && <p className="hint">Give the class the link above. The printed pages and the address on them open the lesson as it was.</p>}
        </details>
      </div>
    </div>
    {showingQr && <QrDialog title={board ? startTitle(lesson!, start!) : guide?.label ?? className} link={link} onClose={() => setShowingQr(false)}>
      {board && <p className="board-address">{asTyped(link)}</p>}
      <p className="dialog-body">{board ? 'Scan this or type the address.' : 'Scan this.'}{!cardless && " Then type the code on the group's card."}{
        !cardless && !board && <> Without a camera, open <strong>{asTyped(tools.siteUrl)}/app</strong> and choose Group card.</>}</p>
    </QrDialog>}
  </section>;
};
