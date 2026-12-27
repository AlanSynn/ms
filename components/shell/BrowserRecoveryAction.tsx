import { RotateCcw } from 'lucide-react';
import type { BrowserRecoveryCandidate } from '../../hooks/useColdAutosaveRecovery';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Dec 27, 9:56 AM", as Intl writes it. Intl first loads its data, a tenth of a second on a slow computer. */
export const backupTimeLabel = (date: Date) =>
  `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getHours() % 12 || 12}:${String(date.getMinutes()).padStart(2, '0')} ${date.getHours() < 12 ? 'AM' : 'PM'}`;

export const BrowserRecoveryAction = ({ candidate, onRecover }: {
  candidate: BrowserRecoveryCandidate;
  onRecover: () => void;
}) => {
  const date = candidate.backedUpAt === undefined ? undefined : new Date(candidate.backedUpAt);
  const knownDate = date && Number.isFinite(date.getTime()) ? date : undefined;
  return <button type="button" className="btn-secondary browser-recovery-action"
    data-testid="recover-browser-backup" onClick={onRecover}>
    <RotateCcw size={16} aria-hidden="true" />
    <span><strong>Recover browser backup</strong>
      <small><span data-capture-mask>{candidate.projectName}</span> · {knownDate
        ? <time dateTime={knownDate.toISOString()}>{backupTimeLabel(knownDate)}</time>
        : 'Backup time unavailable'}</small>
    </span>
  </button>;
};
