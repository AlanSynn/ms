// The Project step's way into working together, while this computer works alone. It has its own file, because it needs a
// connection anyway: the computer does not keep it, and the rest of runtime/live/ loads when somebody uses it.
import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import type { LiveNote } from '../../runtime/live/liveSession';
import type { LiveSpace } from '../../runtime/live/liveSpace';

/** The last room of this browser tab, so that a reload finds the way back. */
export const LIVE_CODE_KEY = 'motionsmith.live.code';
export const rememberedCode = () => { try { return window.sessionStorage.getItem(LIVE_CODE_KEY) ?? ''; } catch { return ''; } };

export const LIVE_NOTES: Record<LiveNote, string> = {
  notFound: 'Check the code. Nobody works with this one now.',
  full: 'Six computers are there already.',
  version: 'Reload to work together.',
  tooLarge: 'The pictures in this project are too large to work on together. Take turns, or share it as a file.',
  tooMany: 'Wait a minute, then try again.',
  unreachable: "Can't connect. Try again, or share the project as a file.",
  ended: 'The others are gone. Your copy stays here.',
  otherProject: 'You opened another project, so you work alone.',
  notKept: 'Try again.',
};

export const WorkTogetherInvite = ({ onInvite, onJoin, note, busy = false }: {
  onInvite: () => void; onJoin: (code: string) => void; note?: LiveNote; busy?: boolean;
}) => {
  const [code, setCode] = useState(rememberedCode);
  return <section className="grid gap-2" data-testid="work-together" aria-label="Work together">
    <div className="section-title">Work together</div>
    <p className="text-xs text-slate-500">Everyone with the code can change this project. {window.location.hostname} keeps it until a day after everyone left.</p>
    <button type="button" className="btn-secondary justify-start" data-feature-id="project.together" data-testid="live-invite" disabled={busy} onClick={onInvite}>
      <UserPlus size={16} aria-hidden="true" /> Invite others
    </button>
    <form className="flex gap-2" onSubmit={event => { event.preventDefault(); onJoin(code); }}>
      <input className="field min-w-0 flex-1" data-testid="live-code" aria-label="Join with a code" placeholder="Join with a code" value={code}
        autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={12} onChange={event => setCode(event.currentTarget.value.toUpperCase())} />
      <button type="submit" className="btn-secondary" data-testid="live-join" disabled={busy || !code.trim()}>Join</button>
    </form>
    {note && !busy && <p className="text-xs" role="status" data-testid="live-note">{LIVE_NOTES[note]}</p>}
  </section>;
};

/** The same before the rest is here. */
export const LiveInvite = ({ load }: { load: () => Promise<LiveSpace> }) => {
  const [state, setState] = useState<'busy' | 'unreachable'>();
  const go = (start: (loaded: LiveSpace) => void) => {
    setState('busy');
    void load().then(start, () => setState('unreachable'));
  };
  return <WorkTogetherInvite busy={state === 'busy'} note={state === 'unreachable' ? state : undefined}
    onInvite={() => go(loaded => loaded.invite())} onJoin={code => go(loaded => void loaded.join(code))} />;
};
