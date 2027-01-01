// What a student sees of the others in the project (DESIGN.md, "Working together"): dots in the header and at the steps, a ring
// around what somebody chose in a list, the card in the Project step, and the question which version to keep.
import { useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, Clock3, Link2, LogOut, Users, WifiOff } from 'lucide-react';
import { useModalDialog } from '../../hooks/useModalDialog';
import type { LiveSession, LiveState } from '../../runtime/live/liveSession';
import type { LiveColor, LivePerson } from '../../shared/liveProtocol';
import { STAGES } from '../shell/workflowStages';
import { toast } from '../../runtime/classSpace/classSpaceEntry';
import { LIVE_NOTES, WorkTogetherInvite } from './LiveInvite';
import '../classSpace/classSpace.css';
import './live.css';

/** Each is at least 4.5 to 1 on white, so that a ring and its word can be read. DESIGN.md has them too. */
const PAINT: Record<LiveColor, string> = { Blue: '#0070f3', Orange: '#cf4a00', Green: '#1a7f37', Pink: '#c2255c', Purple: '#7c3aed', Brown: '#8a5a2b' };
const painted = (color: LiveColor) => ({ '--live': PAINT[color] }) as CSSProperties;
const useLive = (session: LiveSession) => useSyncExternalStore(session.subscribe, session.getState);
const nameOf = ({ color, place }: LivePerson, state: LiveState) => {
  const where = STAGES.find(({ id }) => id === place?.stage)?.label;
  return `${color}, ${color === state.color ? 'you' : place?.away ? 'away' : where ? `in ${where}` : 'here'}`;
};

/** The steps and lists themselves know nothing of the others: what is drawn on them stands in this one style sheet. */
const marks = ({ people, color: own }: LiveState, chosen?: string) => {
  const others = people.filter(({ color, place }) => color !== own && place && !place.away);
  const steps = STAGES.flatMap(({ id }) => {
    const [first, ...more] = others.filter(({ place }) => place!.stage === id).map(({ color }) => PAINT[color]);
    return first ? [`.workflow-rail [data-testid="workflow-stage-${id}"]::after{content:"";position:absolute;right:${.3 + more.length * .4}rem;top:.3rem;width:.6rem;height:.6rem;border-radius:99px;background:${first};box-shadow:${[...more.map((paint, index) => `${(index + 1) * .4}rem 0 ${paint}`), '0 0 0 2px var(--ms-rail)'].join()}}`] : [];
  });
  const entries = others.flatMap(({ color, place }) => {
    const [kind, id] = [place!.key?.split('/')[0], place!.key?.slice(place!.key.indexOf('/') + 1)];
    if (!id) return [];
    const name = CSS.escape(id);
    const entry = kind === 'mechanism' ? place!.key === chosen && '[data-feature-id="design.mechanism"]'
      : `[data-testid=${{ part: 'character-part-item', object: 'scene-object-item', path: 'motion-item' }[kind!]}-${name}]`;
    return entry ? [`${entry}{position:relative;outline:2px solid ${PAINT[color]};outline-offset:1px}${entry}::after{content:"${color}";position:absolute;right:.4rem;top:-.55rem;border-radius:99px;background:${PAINT[color]};padding:0 .4rem;color:#fff;font-size:.6875rem;font-weight:700;line-height:1.1rem}`] : [];
  });
  return [...steps, ...entries].join('\n');
};

/** In the header at every step: who is here. */
export const PeopleHere = ({ session, chosen }: { session: LiveSession; chosen?: string }) => {
  const state = useLive(session);
  if (state.phase !== 'together' || state.people.length < 2) return null;
  return <>
    <style>{marks(state, chosen)}</style>
    <ul className="live-people" data-testid="live-people" aria-label="Working together">
      {state.people.map(person => <li key={person.color} className="live-dot" style={painted(person.color)} title={nameOf(person, state)}
        data-color={person.color} data-you={person.color === state.color || undefined} data-away={person.place?.away || undefined}>
        <span className="sr-only">{nameOf(person, state)}</span>
      </li>)}
    </ul>
  </>;
};

const Names = ({ state }: { state: LiveState }) => <ul className="live-names" data-testid="live-names">
  {state.people.map(person => <li key={person.color} data-away={person.place?.away || undefined}>
    <span className="live-dot" style={painted(person.color)} aria-hidden="true" />{person.color}
    <span>{nameOf(person, state).slice(person.color.length + 2)}</span>
  </li>)}
</ul>;

/** The Project step's card. In a group's project nobody invites: whoever opens it is here. */
export const WorkTogetherCard = ({ session, onInvite, onJoin, ofGroup }: {
  session: LiveSession; onInvite: () => void; onJoin: (code: string) => void; ofGroup: boolean;
}) => {
  const state = useLive(session);
  const [link, setLink] = useState<string>();
  if (state.group || (ofGroup && !state.code)) {
    const note = state.note === 'version' || state.note === 'full' || state.note === 'tooLarge' ? state.note : undefined;
    return state.phase === 'together' || note ? <section className="grid gap-2" data-testid="work-together" aria-label="Work together">
      <div className="section-title">Work together</div>
      {note ? <p className="text-xs" role="status">{LIVE_NOTES[note]}</p> : <Names state={state} />}
    </section> : null;
  }
  if (['alone', 'inviting', 'joining'].includes(state.phase)) {
    return <WorkTogetherInvite onInvite={onInvite} onJoin={onJoin} note={state.note} busy={state.phase !== 'alone'} />;
  }
  const copy = () => {
    const url = `${window.location.origin}${window.location.pathname}#with=${state.code}`;
    navigator.clipboard.writeText(url).then(() => toast('Link copied'), () => setLink(url));
  };
  return <section className="grid gap-2" data-testid="work-together" aria-label="Work together">
    <div className="section-title">Work together</div>
    <strong className="live-code" data-testid="live-code-shown">{state.code}</strong>
    <button type="button" className="btn-secondary justify-start" data-feature-id="project.together" data-testid="live-copy" onClick={copy}><Link2 size={16} aria-hidden="true" /> Copy link</button>
    {link && <input className="class-share-url" readOnly aria-label="Link" value={link} onFocus={event => event.currentTarget.select()} />}
    <Names state={state} />
    <button type="button" className="btn-secondary justify-start" data-testid="live-leave" onClick={() => { session.leave(); toast('You work alone now. The whole project is here.'); }}>
      <LogOut size={16} aria-hidden="true" /> Stop working together
    </button>
  </section>;
};

/** Both sides changed something while the line was gone. Never two versions into one without asking. */
const WhichVersion = ({ session, state, onLater }: { session: LiveSession; state: LiveState; onLater: () => void }) => {
  const ref = useRef<HTMLElement>(null);
  useModalDialog(true, ref, onLater);
  return <div className="modal-backdrop">
    <section ref={ref} role="dialog" aria-modal="true" aria-labelledby="live-choose-title" tabIndex={-1} className="modal-sheet class-dialog class-dialog-body" data-testid="live-choose-dialog">
      <h3 id="live-choose-title" tabIndex={-1} data-autofocus>You and the others changed the project</h3>
      <p>You worked without a connection. Choose one version for everybody.</p>
      {state.note === 'notKept' && <p className="class-field-error" role="alert">Could not keep the other version. Try again.</p>}
      <div className="grid gap-2">
        <button type="button" className="btn-secondary class-choice" data-testid="live-use-theirs" disabled={state.busy} onClick={() => void session.choose(false)}>
          <Users size={16} aria-hidden="true" /><strong>Use theirs</strong><span>Yours stays in Earlier versions.</span>
        </button>
        <button type="button" className="btn-secondary class-choice" data-testid="live-keep-mine" disabled={state.busy} onClick={() => void session.choose(true)}>
          <Check size={16} aria-hidden="true" /><strong>Keep mine</strong><span>The others get yours. Theirs stays in Earlier versions.</span>
        </button>
        <button type="button" className="btn-secondary class-choice" data-testid="live-decide-later" onClick={onLater}>
          <Clock3 size={16} aria-hidden="true" /><strong>Decide later</strong><span>Until then you work alone.</span>
        </button>
      </div>
    </section>
  </div>;
};

/** What the student has to know wherever they are: the line is gone, or there are two versions. */
export const LiveStatus = ({ session, asking, onAsk }: { session: LiveSession; asking: boolean; onAsk: (asking: boolean) => void }) => {
  const state = useLive(session);
  if (state.phase === 'joining' && !state.group) return <span className="class-chip" role="status">Joining…</span>;
  if (state.phase === 'lost') {
    return <span className="class-chip" role="status" data-testid="live-lost"><WifiOff size={14} aria-hidden="true" />No connection. Keep working.</span>;
  }
  if (state.phase !== 'choose') return null;
  return <>
    <span className="class-chip" data-tone="blocker" data-testid="live-choose">
      <AlertTriangle size={14} aria-hidden="true" />Choose a version
      <button type="button" className="btn-secondary" onClick={() => onAsk(true)}>Choose</button>
    </span>
    {asking && createPortal(<WhichVersion session={session} state={state} onLater={() => onAsk(false)} />, document.body)}
  </>;
};
