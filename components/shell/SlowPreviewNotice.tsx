import { useEffect, useState } from "react";

import { highResolutionSessionController as controller } from "../../runtime/render/adaptiveHighResolutionController";
import {
  isSlowPreviewNoticeDismissed,
  rememberSlowPreviewNoticeDismissed,
} from "../../utils/slowPreviewNoticePreference";

type SlowPreviewNoticeProps = {
  onUseFast: () => void;
  onStatus: (message: string) => void;
};

// One answer per page session: picking High again later does not re-raise an
// old measurement. Keep High is also remembered for this browser.
let answeredThisSession = false;

/**
 * Offers the Fast preset once the High preview is still slow at its lowest
 * resolution. It only suggests: the preset changes when the student picks Use
 * Fast. The shell mounts it lazily while High is selected, so neither this
 * module nor the adaptive controller joins the startup bundle. It uses the
 * same status-bar pattern as UpdateBanner and never covers the workbench.
 */
export const SlowPreviewNotice = ({ onUseFast, onStatus }: SlowPreviewNoticeProps) => {
  const [slow, setSlow] = useState(() => controller.snapshot().slowAtLowest);
  const [answered, setAnswered] = useState(answeredThisSession);
  useEffect(() => controller.subscribeSlowPreview(() => setSlow(true)), []);

  if (!slow || answered || isSlowPreviewNoticeDismissed()) return null;
  const answer = () => {
    answeredThisSession = true;
    setAnswered(true);
  };
  return (
    <span
      className="status-cache-pill inline-flex items-center gap-2"
      data-testid="slow-preview-notice"
      role="status"
    >
      Preview is slow.
      <button
        type="button"
        className="btn-secondary"
        data-testid="slow-preview-use-fast"
        onClick={() => {
          answer();
          onUseFast();
          onStatus("Preview quality: Fast. Change it in Options.");
        }}
      >
        Use Fast
      </button>
      <button
        type="button"
        className="btn-secondary"
        data-testid="slow-preview-keep-high"
        onClick={() => {
          answer();
          rememberSlowPreviewNoticeDismissed();
        }}
      >
        Keep High
      </button>
    </span>
  );
};
