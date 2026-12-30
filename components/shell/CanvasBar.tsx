import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, Eye } from 'lucide-react';

/** The one bar under every canvas. A step puts its playback and its view controls into it from wherever they live. */
export const CanvasBarHost = createContext<HTMLElement | null>(null);
/** The player that Project, Path, Design and Assembly share. */
export const SharedPlayer = createContext<ReactNode>(null);
export const SharedPlayerSlot = () => useContext(SharedPlayer);

export const InCanvasBar = ({ children }: { children: ReactNode }) => {
  const host = useContext(CanvasBarHost);
  return host && createPortal(children, host);
};

export type ShownLayer = { label: string; on: boolean; toggle: () => void; testId?: string; featureId?: string };
export type LookFrom = { label: string; on: boolean; look: () => void; testId?: string };

/** What a canvas offers for looking at the work: flat or turning, all of it, and what is drawn. */
export const ViewControls = ({ mode, onMode, onFit, layers, looks = [], more, testId }: {
  mode: '2d' | '3d';
  onMode: (mode: '2d' | '3d') => void;
  onFit: () => void;
  layers: readonly ShownLayer[];
  /** The sides from which a turning view can be seen. */
  looks?: readonly LookFrom[];
  more?: ReactNode;
  testId?: string;
}) => {
  const listRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: PointerEvent) => {
      const list = listRef.current;
      // It stays for the rest of the bar: somebody shows an arrow and then presses Play.
      if (list?.open && !list.closest('.canvas-bar')?.contains(event.target as Node)) list.open = false;
    };
    document.addEventListener('pointerdown', close, true);
    return () => document.removeEventListener('pointerdown', close, true);
  }, []);
  return <InCanvasBar>
    <div className="view-controls" role="group" aria-label="View" data-testid={testId}>
      <div className="view-switch" role="group" aria-label="2D or 3D">
        {(['2d', '3d'] as const).map(each => <button key={each} type="button" data-testid={testId && `${testId}-${each}`}
          aria-pressed={mode === each} onClick={() => onMode(each)}>{each.toUpperCase()}</button>)}
      </div>
      <button type="button" data-testid={testId && `${testId}-fit`} onClick={onFit}>Fit</button>
      <details ref={listRef} className="show-list" onKeyDown={event => {
        if (event.key !== 'Escape' || !listRef.current?.open) return;
        event.stopPropagation();
        listRef.current.open = false;
        listRef.current.querySelector('summary')?.focus();
      }}>
        <summary><Eye size={18} aria-hidden="true" />Show</summary>
        <div className="show-list-items">
          {layers.map(({ label, on, toggle, testId, featureId }) => (
            <button key={label} type="button" role="checkbox" aria-checked={on} data-testid={testId} data-feature-id={featureId} onClick={toggle}>
              <span className="show-list-box">{on && <Check size={14} strokeWidth={3} aria-hidden="true" />}</span>{label}
            </button>
          ))}
          {mode === '3d' && looks.length > 0 && <div className="show-list-looks" role="group" aria-label="Look from">
            <span>Look from</span>
            {looks.map(({ label, on, look, testId }) => <button key={label} type="button" aria-pressed={on} data-testid={testId} onClick={look}>{label}</button>)}
          </div>}
          {more}
        </div>
      </details>
    </div>
  </InCanvasBar>;
};
