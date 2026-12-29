import { Component, startTransition, useEffect, useId, useReducer, useRef, useState, type ComponentType, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useModalDialog } from "../../hooks/useModalDialog";
import { loadAhead } from "../../runtime/onDemand";
import { isNoConnection, NO_CONNECTION, siteAnswers, watchSite } from "../../runtime/siteAnswers";

/**
 * Parts of the app that load when they are first needed, or ahead of that. Without a connection a part
 * can be asked for as often as it takes (`runtime/arriveFirst.ts` says why), so Try again works in its place.
 */

type Problem = "offline" | "missing";

/** While `waiting`, looks for the site again and calls back once it answers. */
const useReturn = (waiting: boolean, onReturn?: () => void) => {
  const latest = useRef(onReturn);
  latest.current = onReturn;
  useEffect(() => waiting ? watchSite(() => latest.current?.()) : undefined, [waiting]);
};

/** Says in the part's own place why it is not there. A part that opens over the work can be left (`onClose`). */
const PartNotice = ({ problem, onAgain, onClose }: { problem: Problem; onAgain?: () => void; onClose?: () => void }) => {
  const [unreachable, setUnreachable] = useState(false);
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  useModalDialog(Boolean(onClose), box, () => onClose?.());
  useReturn(problem === "offline", onAgain);
  // A file the browser refuses comes back with the page. The work is in the browser backup, but
  // without a connection the page would not come back, so the site is asked first.
  const reload = async () => {
    if (await siteAnswers()) window.location.reload();
    else setUnreachable(true);
  };
  const notice = (
    <div ref={box} className={onClose ? "modal-sheet part-notice" : "part-notice"} data-part-failed={problem} tabIndex={-1}
      role={onClose ? "alertdialog" : "alert"} aria-modal={onClose && true} aria-labelledby={titleId}>
      <strong id={titleId}>{problem === "offline" || unreachable ? "No connection" : "This did not load"}</strong>
      <div className="flex gap-2">
        {onClose && <button type="button" className="btn-secondary" onClick={onClose}>Close</button>}
        <button type="button" className="btn-primary" data-autofocus onClick={problem === "offline" && onAgain ? onAgain : () => void reload()}>
          {problem === "offline" ? "Try again" : "Reload"}
        </button>
      </div>
    </div>
  );
  return onClose ? createPortal(<div className="modal-backdrop">{notice}</div>, document.body) : notice;
};

export type Part<Props> = ComponentType<Props> & { preload: () => Promise<unknown> };

/**
 * Like React.lazy, but a failed load shows a notice and can be tried again, and the part is there as soon as its
 * file is: React shows what Suspense puts in its place for at least 300 ms. `waiting` is what stands there until then.
 * `close` belongs to a part that opens over the work. A part that `appears` by itself is not missed, so it says
 * nothing: it closes if it can, or comes once the site answers.
 */
export const part = <Props extends object>(load: () => Promise<ComponentType<Props>>, { waiting, close, appears }: {
  waiting?: (props: Props) => ReactNode;
  close?: (props: Props) => () => void;
  appears?: (props: Props) => boolean;
} = {}): Part<Props> => {
  let Ready: ComponentType<Props> | undefined;
  let problem: Problem | undefined;
  let pending: Promise<void> | undefined;
  const start = () => pending ??= load().then(
    (part) => { Ready = part; problem = undefined; },
    (error: unknown) => { problem = isNoConnection(error) ? "offline" : "missing"; },
  ).finally(() => { pending = undefined; });
  const Shown = (props: Props) => {
    const [, redraw] = useReducer((count: number) => count + 1, 0);
    const coming = Ready || problem ? undefined : start();
    useEffect(() => {
      let wanted = true;
      void coming?.then(() => { if (wanted) startTransition(redraw); });
      return () => { wanted = false; };
    }, [coming]);
    const again = () => { problem = undefined; redraw(); };
    const leave = close?.(props);
    const silent = Boolean(problem && !Ready && appears?.(props));
    useReturn(silent && !leave && problem === "offline", again);
    useEffect(() => { if (silent) leave?.(); }, [silent]);
    // Coming back to a part that had no connection asks again.
    useEffect(() => () => { if (problem === "offline") problem = undefined; }, []);
    if (Ready) return <Ready {...props} />;
    if (!problem) return waiting?.(props);
    return silent ? null : <PartNotice problem={problem} onAgain={again} onClose={leave} />;
  };
  // A part nobody opened has no notice to show. Loading ahead hears of a lost connection, and asks again later.
  const come = async () => {
    if (Ready) return;
    await start();
    if (problem === "offline") { problem = undefined; throw new Error(NO_CONNECTION); }
  };
  loadAhead(come);
  return Object.assign(Shown, { preload: () => come().catch(() => undefined) });
};

/** Keeps the menus, Save Project, and the other steps when one part breaks. */
export class PartBoundary extends Component<{ children: ReactNode; of?: unknown }, { broke: boolean }> {
  state = { broke: false };
  static getDerivedStateFromError() { return { broke: true }; }
  componentDidUpdate(previous: { of?: unknown }) {
    if (this.state.broke && previous.of !== this.props.of) this.setState({ broke: false });
  }
  render() {
    return this.state.broke
      ? <PartNotice problem="missing" />
      : this.props.children;
  }
}
