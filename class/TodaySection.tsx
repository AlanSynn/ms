// Today's lesson (docs/class-space.md, "Lesson links"): one link for the whole
// class. A group's card says which group it is, so the link says only the guide
// and the questions. Start cards hold both, for a class that scans instead.
import { useId, useState } from 'react';
import { classJoinUrl, type ClassDetailResponse, type ClassStart } from '../shared/classProtocol';
import { isMechanismTypeEnabled } from '../utils/mechanismTemplates';
import { CLASSROOM_LESSONS } from '../utils/project';
import { groupCardsFile, printableCards } from './cardsPdf';
import { downloadBlob } from './download';
import { plural } from './format';
import { QrDialog } from './QrDialog';
import { ActionLine, type PageTools } from './ui';
import { useAction } from './useAction';
import { safeFileName } from './zip';

const GUIDES = CLASSROOM_LESSONS.filter(lesson => isMechanismTypeEnabled(lesson.mechanismType));
/** The landing page's example links offer the same question set. */
export const JOURNAL_QUESTIONS = 'motion-journal';

export const TodaySection = ({ detail, tools }: { detail: ClassDetailResponse; tools: PageTools }) => {
  const { busy, message, run, setMessage } = useAction(tools.onError);
  const [guideId, setGuideId] = useState('');
  const [journal, setJournal] = useState(false);
  const [showingQr, setShowingQr] = useState(false);
  const id = useId();
  const { name: className, archivedAt } = detail.class;
  if (archivedAt !== null) return null;
  const guide = GUIDES.find(lesson => lesson.id === guideId);
  const start: ClassStart = { lesson: guide?.id, assessment: journal ? JOURNAL_QUESTIONS : undefined };
  const link = classJoinUrl(tools.siteUrl, null, start);
  const { cards, missing } = printableCards(detail.groups);
  const startCards = guide !== undefined && cards.length > 0;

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
    downloadBlob(await groupCardsFile({ className, siteUrl: tools.siteUrl, groups: cards, title, start: { ...start, label: guide!.label } }),
      `${safeFileName(className, 'Class')} ${guide!.label} start cards.pdf`);
    return missing ? `Printed ${plural(cards.length, 'card')}. ${plural(missing, 'group')} need a new card first.` : undefined;
  }, 'Could not make the cards.');

  return <section className="section-block" aria-labelledby="today-title" data-testid="teacher-today">
    <h2 id="today-title">Today's lesson</h2>
    <div className="today-choices">
      <div className="field">
        <label className="field-label" htmlFor={`${id}-guide`}>Guide</label>
        <select id={`${id}-guide`} value={guideId} onChange={event => { setGuideId(event.target.value); setMessage(null); }}>
          <option value="">Students choose</option>
          {GUIDES.map(lesson => <option key={lesson.id} value={lesson.id}>{lesson.label}</option>)}
        </select>
      </div>
      <label className="toggle-row">
        <span>
          <strong>Journal questions</strong>
          <span className="hint">One question in Foundry and one in Assembly.</span>
        </span>
        <input type="checkbox" checked={journal} onChange={event => { setJournal(event.target.checked); setMessage(null); }} />
      </label>
    </div>
    <div className="field">
      <label className="field-label" htmlFor={`${id}-link`}>Link for the class</label>
      <div className="field-row link-row">
        <input id={`${id}-link`} readOnly value={link} aria-describedby={`${id}-hint`} onFocus={event => event.target.select()} data-testid="teacher-today-link" />
        <button type="button" className="button primary" disabled={busy !== null} onClick={() => void copy()}>Copy link</button>
      </div>
      <p className="hint" id={`${id}-hint`}>Each group signs in with its card, then {guide ? `starts ${guide.label}` : 'chooses a guide'} or continues its project.{
        startCards && ' With a start card, one scan does both.'}</p>
    </div>
    <div className="row-actions">
      <button type="button" className="button" onClick={() => setShowingQr(true)}>Show QR code</button>
      <a className="button" href={`https://classroom.google.com/share?url=${encodeURIComponent(link)}`} target="_blank" rel="noopener noreferrer">Share to Google Classroom</a>
      {startCards && <button type="button" className="button" disabled={busy !== null} aria-busy={busy === 'print' || undefined}
        onClick={() => void printStartCards()}>{busy === 'print' ? 'Making cards…' : 'Print start cards'}</button>}
    </div>
    <ActionLine message={message} testId="teacher-today-status" />
    {showingQr && <QrDialog title={guide?.label ?? className} link={link} siteUrl={tools.siteUrl} onClose={() => setShowingQr(false)} />}
  </section>;
};
