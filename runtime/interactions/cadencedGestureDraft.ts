import { CADENCE_EARLY_TOLERANCE_MS } from '../playback/cadencedPlaybackSampler';

export type GestureDraftScheduler = {
  now: () => number;
  requestFrame: (callback: (time: number) => void) => number;
  cancelFrame: (handle: number) => void;
};

export type CadencedGestureDraftOptions = {
  minFrameIntervalMs?: number;
  scheduler?: GestureDraftScheduler;
};

const browserScheduler = (): GestureDraftScheduler => ({
  now: () => performance.now(),
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (handle) => cancelAnimationFrame(handle),
});

/** `frameTime` is the time of the animation frame that hands the state over, if one does. */
type GestureDraftListener<Snapshot> = (snapshot: Snapshot | null, frameTime?: number) => void;

/** Hands the newest state of a gesture to its listeners once per frame, and at most once per interval. */
export const createCadencedGestureDraft = <Snapshot>({
  minFrameIntervalMs = 1000 / 60,
  scheduler = browserScheduler(),
}: CadencedGestureDraftOptions = {}) => {
  const listeners = new Set<GestureDraftListener<Snapshot>>();
  let current: Snapshot | null = null;
  let pending: Snapshot | null = null;
  let frameHandle: number | null = null;
  let lastEmitTime = Number.NEGATIVE_INFINITY;
  let emissionCount = 0;

  const emit = (snapshot: Snapshot | null, time: number, frameTime?: number) => {
    current = snapshot;
    pending = null;
    lastEmitTime = time;
    emissionCount += 1;
    listeners.forEach((listener) => listener(snapshot, frameTime));
  };

  const cancelPendingFrame = () => {
    if (frameHandle === null) return;
    scheduler.cancelFrame(frameHandle);
    frameHandle = null;
  };

  const schedulePending = () => {
    if (frameHandle !== null || !pending) return;
    frameHandle = scheduler.requestFrame((time) => {
      frameHandle = null;
      if (!pending) return;
      if (time - lastEmitTime < minFrameIntervalMs - CADENCE_EARLY_TOLERANCE_MS) {
        schedulePending();
        return;
      }
      emit(pending, time, time);
    });
  };

  const publish = (snapshot: Snapshot, force = false) => {
    pending = snapshot;
    if (!force) return schedulePending();
    cancelPendingFrame();
    emit(snapshot, scheduler.now());
  };

  const flush = () => {
    if (!pending) return current;
    cancelPendingFrame();
    emit(pending, scheduler.now());
    return current;
  };

  const clear = () => {
    cancelPendingFrame();
    pending = null;
    if (current) emit(null, scheduler.now());
    lastEmitTime = Number.NEGATIVE_INFINITY;
  };

  const subscribe = (listener: GestureDraftListener<Snapshot>) => {
    listeners.add(listener);
    listener(current);
    return () => {
      listeners.delete(listener);
    };
  };

  const dispose = () => {
    cancelPendingFrame();
    pending = null;
    current = null;
    listeners.clear();
  };

  return {
    publish,
    flush,
    clear,
    subscribe,
    dispose,
    getSnapshot: () => current,
    getEmissionCount: () => emissionCount,
  };
};
