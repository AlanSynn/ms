import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, Eye } from 'lucide-react';
import { useKept } from '../../hooks/useKept';
import { LAYERS, LAYER_FEATURES, OPENING_LAYERS, type LayerId } from '../../utils/shownLayers';

const BarPlaces = createContext<{ player: HTMLElement | null; view: HTMLElement | null }>({ player: null, view: null });
const SharedPlayer = createContext<ReactNode>(null);
/** The player of Project, Path, Design and Assembly, on its way from the app to the bar. */
export const SharedPlayerProvider = SharedPlayer.Provider;
export const SharedPlayerSlot = () => useContext(SharedPlayer);

/**
 * A canvas with the one bar below it: playback on the left, the view on the right. What is on the canvas puts its own
 * controls into the bar with InCanvasBar, and an empty bar takes no room.
 */
export const CanvasWithBar = ({ player, children }: { player?: ReactNode; children: ReactNode }) => {
  const [playerPlace, setPlayerPlace] = useState<HTMLDivElement | null>(null);
  const [viewPlace, setViewPlace] = useState<HTMLDivElement | null>(null);
  const places = useMemo(() => ({ player: playerPlace, view: viewPlace }), [playerPlace, viewPlace]);
  return <>
    <BarPlaces.Provider value={places}>{children}</BarPlaces.Provider>
    <div className="canvas-bar">
      <div ref={setPlayerPlace} className="canvas-bar-player">{player}</div>
      <div ref={setViewPlace} className="canvas-bar-view" />
    </div>
  </>;
};

export const InCanvasBar = ({ place, children }: { place: 'player' | 'view'; children: ReactNode }) => {
  const host = useContext(BarPlaces)[place];
  return host && createPortal(children, host);
};

export const useShownLayers = () => useKept('layers', OPENING_LAYERS);

/** What the View menu and its shortcuts do on the canvas that is open. */
export const canvasView: { current?: { fit: () => void; zoomBy: (factor: number) => void } } = {};

export type LookFrom = { label: string; on: boolean; look: () => void };

type ViewControlsProps = {
  mode: '2d' | '3d';
  onMode: (mode: '2d' | '3d') => void;
  onFit: () => void;
  zoomBy: (factor: number) => void;
  layers: readonly LayerId[];
  /** The sides from which a turning view can be seen. */
  looks?: readonly LookFrom[];
  onFullScene?: () => void;
};

export const ViewButtons = ({ mode, onMode, onFit, zoomBy, layers, looks = [], onFullScene }: ViewControlsProps) => {
  const [shown, setShown] = useShownLayers();
  const listRef = useRef<HTMLDetailsElement>(null);
  const turnable = mode === '3d' && looks.length > 0;
  useEffect(() => {
    const view = { fit: onFit, zoomBy };
    canvasView.current = view;
    return () => { if (canvasView.current === view) canvasView.current = undefined; };
  });
  useEffect(() => {
    const close = (event: Event) => {
      const list = listRef.current;
      // A press or the keyboard goes on elsewhere. It stays for the rest of the bar: somebody shows an arrow and then presses Play.
      if (list?.open && !list.closest('.canvas-bar')?.contains(event.target as Node)) list.open = false;
    };
    const events = ['pointerdown', 'focusin'];
    events.forEach(name => document.addEventListener(name, close, true));
    return () => events.forEach(name => document.removeEventListener(name, close, true));
  }, []);
  return <>
    <div className="view-switch" role="group" aria-label="2D or 3D">
      {(['2d', '3d'] as const).map(each => <button key={each} type="button" data-testid={`view-${each}`}
        aria-pressed={mode === each} onClick={() => { if (mode !== each) onMode(each); }}>{each.toUpperCase()}</button>)}
    </div>
    <button type="button" data-testid="view-fit" onClick={onFit}>Fit</button>
    {(layers.length > 0 || turnable) && <details ref={listRef} className="show-list" onKeyDown={event => {
      const list = event.currentTarget;
      if (event.key !== 'Escape' || !list.open) return;
      event.stopPropagation();
      list.open = false;
      list.querySelector('summary')?.focus();
    }}>
      <summary data-testid="view-show" data-feature-id="view.show"><Eye size={18} aria-hidden="true" />Show</summary>
      <div className="show-list-panel">
        <div role="group" aria-label="Show">
          {layers.map(id => <button key={id} type="button" role="checkbox" aria-checked={shown[id]}
            data-testid={`show-${id}`} data-feature-id={(LAYER_FEATURES as Partial<Record<LayerId, string>>)[id]} onClick={() => setShown(all => ({ ...all, [id]: !all[id] }))}>
            <span className="show-list-box">{shown[id] && <Check size={14} strokeWidth={3} aria-hidden="true" />}</span>{LAYERS[id]}
          </button>)}
        </div>
        {turnable && <div className="show-list-looks" role="group" aria-label="Look from">
          <span>Look from</span>
          {looks.map(({ label, on, look }) => <button key={label} type="button" aria-pressed={on} onClick={look}>{label}</button>)}
        </div>}
        {onFullScene && <button type="button" onClick={onFullScene}>Full scene</button>}
      </div>
    </details>}
  </>;
};

/** What every canvas offers for looking at the work: flat or turning, all of it, closer, and what is drawn. */
export const ViewControls = (props: ViewControlsProps) => <InCanvasBar place="view"><ViewButtons {...props} /></InCanvasBar>;
