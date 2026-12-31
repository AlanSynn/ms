// The Project pane's way into a group while this device is in none. The class entry
// shows it before the class space loads, so it uses no class space styles.
import { Users } from 'lucide-react';

export const GroupCardInvite = ({ onOpen, busy = false, failed = false }: { onOpen: () => void; busy?: boolean; failed?: boolean }) =>
  <section className="grid gap-2" data-testid="class-invite" aria-label="Group">
    <div className="section-title">Group</div>
    <p className="text-xs text-slate-500">Work on it with your group. The code is on your teacher&apos;s card.</p>
    <button type="button" className="btn-secondary justify-start" data-feature-id="project.group" data-testid="class-open-group-card" disabled={busy} onClick={onOpen}>
      <Users size={16} aria-hidden="true" /> Group card
    </button>
    {failed && !busy && <p className="text-xs" role="status">Can&apos;t reach the class. Try again.</p>}
  </section>;
