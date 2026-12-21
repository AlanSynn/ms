// "Keep High" on the slow-preview notice is remembered for this browser, beside
// the session preset and outside ProjectState and undo history, so a student who
// chose it is not asked again. Only the lazily loaded notice imports this module.
const SLOW_PREVIEW_NOTICE_KEY = 'motionsmith.slow-preview-notice';

let dismissed: boolean | undefined;

export const isSlowPreviewNoticeDismissed = (): boolean => {
    if (dismissed !== undefined) return dismissed;
    try {
        dismissed = window.localStorage.getItem(SLOW_PREVIEW_NOTICE_KEY) === 'dismissed';
    } catch {
        dismissed = false;
    }
    return dismissed;
};

export const rememberSlowPreviewNoticeDismissed = () => {
    dismissed = true;
    try {
        window.localStorage.setItem(SLOW_PREVIEW_NOTICE_KEY, 'dismissed');
    } catch {
        // Storage unavailable; the notice stays dismissed for this page load.
    }
};

/** Test seam: forget the cached answer so a test can read storage again. */
export const resetSlowPreviewNoticeForTests = () => {
    dismissed = undefined;
};
