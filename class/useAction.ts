// One busy flag and one result line per section: a section runs one action at a
// time, says what happened next to its controls, and hands errors to the page
// (which signs the teacher out on a 401).
import { useCallback, useRef, useState } from 'react';
import { errorText } from './format';

export type ActionMessage = { tone: 'ok' | 'error'; text: string };
export type OnError = (error: unknown) => void;

export const useAction = (onError: OnError) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<ActionMessage | null>(null);
  const running = useRef(false);
  /** `failed` names the action in its error line ("Could not download Robot arm."), where the button alone would not. */
  const run = useCallback(async (key: string, task: () => Promise<string | void>, failed?: string) => {
    if (running.current) return;
    running.current = true;
    setBusy(key);
    setMessage(null);
    try {
      const done = await task();
      if (done) setMessage({ tone: 'ok', text: done });
    } catch (error) {
      onError(error);
      setMessage({ tone: 'error', text: failed ? `${failed} ${errorText(error)}` : errorText(error) });
    } finally {
      running.current = false;
      setBusy(null);
    }
  }, [onError]);
  return { busy, message, run, setMessage };
};
