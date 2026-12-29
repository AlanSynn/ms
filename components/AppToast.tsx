import { useEffect, useState } from "react";
import { Info } from "lucide-react";

const TOAST_EVENT = "motionsmith:toast";
const TOAST_VISIBLE_MS = 7000;

/**
 * A passing notice where students see it, unlike the command status strip. The class space sends them
 * (`runtime/classSpace/classSpaceEntry.tsx`).
 */
export const AppToast = () => {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let hideTimer: number | undefined;
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<{ message: string }>).detail;
      if (!detail?.message) return;
      setMessage(detail.message);
      window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(
        () => setMessage(null),
        TOAST_VISIBLE_MS,
      );
    };
    window.addEventListener(TOAST_EVENT, onToast);
    return () => {
      window.clearTimeout(hideTimer);
      window.removeEventListener(TOAST_EVENT, onToast);
    };
  }, []);

  // The live region stays mounted while empty, so a new message is announced (WCAG 4.1.3).
  return (
    <div role="status" aria-live="polite" data-testid={message ? "app-toast" : undefined} className="app-toast">
      {message && (
        <div className="app-toast-card">
          <Info className="app-toast-icon h-4 w-4" aria-hidden />
          <span>{message}</span>
        </div>
      )}
    </div>
  );
};
