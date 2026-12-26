import { part } from "../ui/part";
import { Suspense } from 'react';
import type { AppStage } from '../../types';
import type { StudentSupport } from '../../hooks/useStudentSupport';
import { SupportDialog } from './SupportDialog';
import { FeedbackPanel } from './FeedbackPanel';
import { WhatsNewPanel } from './WhatsNewPanel';
import { releaseNotesForVersion } from '../../utils/releaseNotes';
import './support.css';

// The full catalog loads with this panel chunk; startup reads only utils/releaseNoteIndex.ts.
const RELEASE_HISTORY = releaseNotesForVersion(__APP_VERSION__);

const FeatureSearchPanel = part(async () => (await import('./FeatureSearchPanel')).FeatureSearchPanel);

export const StudentSupportPanels = ({ support, stage }: { support: StudentSupport; stage: AppStage }) => {
  if (!support.surface) return null;
  const title = support.surface === 'search' ? 'Find a feature' : support.surface === 'feedback' ? 'Feedback' : "What's new";
  return <SupportDialog title={title} testId={`support-${support.surface}`} onClose={support.close}
    returnFocus={support.returnFocus} startup={support.startupAnnouncement} scrollBody={support.surface === 'whatsNew'}>
    {support.surface === 'search' && <Suspense fallback={<>
      <p role="status" className="support-muted">Opening search…</p>
      <button className="btn-secondary" onClick={support.close}>Close</button>
    </>}>
      <FeatureSearchPanel stage={stage} onReveal={support.reveal}
        onSuggest={support.suggest} onClose={support.close} notice={support.notice} />
    </Suspense>}
    {support.surface === 'feedback' && <FeedbackPanel feedback={support.feedback}
      onClose={support.close} onDiscard={support.discard} />}
    {support.surface === 'whatsNew' && <WhatsNewPanel entries={RELEASE_HISTORY}
      startup={support.startupAnnouncement} onRendered={support.noteRendered}
      onReveal={support.reveal} onClose={support.close} />}
  </SupportDialog>;
};
