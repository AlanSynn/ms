import type { RenderPerformancePolicy } from "../../utils/renderPerformancePolicy";

export const HIGH_RESOLUTION_SCALE_LADDER = Object.freeze([
  0.5,
  0.75,
  1,
  1.25,
  1.5,
  2,
] as const);

export const HIGH_RESOLUTION_ADAPTATION_RULES = Object.freeze({
  badWindowSize: 60,
  /** A window that is already certain to be bad ends after this, so a slow computer does not wait for 60 pictures. */
  certainlyBadAfterMs: 500,
  goodWindowSize: 120,
  goodWindowsPerUpshift: 2,
  upshiftCooldownMs: 5_000,
  goodP95MaxMs: 33.3,
  goodIntervalMaxMs: 50,
} as const);

export const shouldRecordAdaptiveSubmission = (continuous?: boolean) =>
  continuous === true;

// High already renders at its lowest pixel ratio when it reaches ladder index 0,
// so lasting slowness there cannot be fixed silently. This many consecutive bad
// windows at that rung raise the slow-preview signal, which the shell turns into
// a notice offering the Fast preset (it never switches presets on its own).
export const SLOW_PREVIEW_WINDOWS_AT_LOWEST = 2;
// A stall at the lowest rung counts as one bad window, but a gap longer than
// this is treated as a hidden or suspended tab, not as slow rendering.
export const SLOW_PREVIEW_MAX_STALL_MS = 1000;
// While any drag owns the session (camera orbit or pan, path drawing, path
// point or part drags), High renders at the ladder floor, Balanced's 0.5 cap,
// so pointer feedback costs no more than Balanced. The ladder underneath is
// unchanged, and its resolution returns this long after the last release.
export const INTERACTION_SHARPEN_DELAY_MS = 250;

const BAD_WINDOW_SIZE = HIGH_RESOLUTION_ADAPTATION_RULES.badWindowSize;
/** Whether more than 5% of a window takes over 42 ms, or one picture over 75. True for a part of it is true for all. */
const isBadWindow = (intervals: readonly number[]) =>
  intervals.filter((ms) => ms > 42).length > BAD_WINDOW_SIZE * 0.05 ||
  intervals.some((ms) => ms > 75);
const GOOD_WINDOW_SIZE = HIGH_RESOLUTION_ADAPTATION_RULES.goodWindowSize;
const UPSHIFT_COOLDOWN_MS =
  HIGH_RESOLUTION_ADAPTATION_RULES.upshiftCooldownMs;

type PendingScaleChange =
  | { direction: "down"; targetIndex: number }
  | { direction: "up"; targetIndex: number; eligibleAt: number };

export type AdaptiveHighResolutionSnapshot = {
  requestedCap: number;
  ladderCap: number;
  availableCap: number;
  pendingDirection: "up" | "down" | "none";
  consecutiveGoodWindows: number;
  slowAtLowest: boolean;
  /** True while a drag holds High at the ladder floor (and until it sharpens). */
  interactionFloor: boolean;
  /** True while nothing plays and nobody drags: one picture, so it can afford every pixel of the screen. */
  still: boolean;
};

export type AdaptiveControllerTimers = {
  setTimeout: (callback: () => void, delayMs: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

const browserTimers: AdaptiveControllerTimers = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) =>
    globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
};

export type AdaptiveHighResolutionController = {
  snapshot: () => AdaptiveHighResolutionSnapshot;
  setAvailableCap: (cap: number) => void;
  recordSubmission: (submittedAtMs: number) => void;
  resetSubmissionWindow: () => void;
  recordContextLoss: () => void;
  setGestureActive: (owner: object, active: boolean) => void;
  setPlaybackActive: (owner: object, active: boolean) => void;
  setTopologyBuildActive: (owner: object, active: boolean) => void;
  subscribe: (listener: (snapshot: AdaptiveHighResolutionSnapshot) => void) => () => void;
  /** Called once when the preview is still slow at the lowest High resolution. */
  subscribeSlowPreview: (listener: () => void) => () => void;
};

/**
 * Hold the shared High session at its current DPR while an initial retained
 * scene is incomplete. The returned release is idempotent so both normal
 * completion and React cleanup can own the same lease safely.
 */
export const acquireAdaptiveTopologyBuildLease = (
  controller: Pick<AdaptiveHighResolutionController, "setTopologyBuildActive">,
  owner: object,
) => {
  let active = true;
  controller.setTopologyBuildActive(owner, true);
  return () => {
    if (!active) return;
    active = false;
    controller.setTopologyBuildActive(owner, false);
  };
};

const percentile = (sorted: readonly number[], quantile: number) => {
  if (sorted.length === 0) return 0;
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(sorted.length * quantile) - 1),
  );
  return sorted[index];
};

export const createAdaptiveHighResolutionController = (
  timers: AdaptiveControllerTimers = browserTimers,
): AdaptiveHighResolutionController => {
  const listeners = new Set<(snapshot: AdaptiveHighResolutionSnapshot) => void>();
  const slowPreviewListeners = new Set<() => void>();
  const gestures = new Set<object>();
  const topologyBuilds = new Set<object>();
  const playbacks = new Set<object>();
  let ladderIndex = HIGH_RESOLUTION_SCALE_LADDER.indexOf(1);
  let availableCap = Number.POSITIVE_INFINITY;
  let previousSubmissionAt: number | undefined;
  let badWindow: number[] = [];
  let goodWindow: number[] = [];
  let consecutiveGoodWindows = 0;
  let lastScaleChangeAt: number | undefined;
  let pending: PendingScaleChange | undefined;
  let slowWindowsAtLowest = 0;
  let slowAtLowest = false;
  let interactionFloor = false;
  let still = true;
  let sharpenTimer: unknown;

  const isSafeBoundary = () => gestures.size === 0 && topologyBuilds.size === 0;
  const requestedCap = () => Math.min(
    interactionFloor
      ? HIGH_RESOLUTION_SCALE_LADDER[0]
      : HIGH_RESOLUTION_SCALE_LADDER[ladderIndex],
    availableCap,
  );
  const snapshot = (): AdaptiveHighResolutionSnapshot => ({
    requestedCap: requestedCap(),
    ladderCap: HIGH_RESOLUTION_SCALE_LADDER[ladderIndex],
    availableCap,
    pendingDirection: pending?.direction ?? "none",
    consecutiveGoodWindows,
    slowAtLowest,
    interactionFloor,
    still,
  });
  const emit = () => {
    const next = snapshot();
    listeners.forEach((listener) => listener(next));
  };
  const clearWindows = () => {
    badWindow = [];
    goodWindow = [];
    consecutiveGoodWindows = 0;
  };
  // Only windows measured entirely at the lowest rung count, and cold topology
  // construction is one-time work rather than lasting slowness.
  const noteLowestRungWindow = (slow: boolean) => {
    if (ladderIndex !== 0 || pending || topologyBuilds.size > 0) return;
    if (!slow) {
      slowWindowsAtLowest = 0;
      return;
    }
    slowWindowsAtLowest += 1;
    if (slowAtLowest || slowWindowsAtLowest < SLOW_PREVIEW_WINDOWS_AT_LOWEST) return;
    slowAtLowest = true;
    slowPreviewListeners.forEach((listener) => listener());
  };
  const queueDown = (steps: number) => {
    const targetIndex = Math.max(0, ladderIndex - steps);
    if (targetIndex === ladderIndex) return;
    if (pending?.direction === "down") {
      pending = {
        direction: "down",
        targetIndex: Math.min(pending.targetIndex, targetIndex),
      };
    } else {
      pending = { direction: "down", targetIndex };
    }
    clearWindows();
  };
  const queueSevereDown = () => {
    pending = { direction: "down", targetIndex: 0 };
    clearWindows();
  };
  const applyPendingAtBoundary = (nowMs: number) => {
    if (!pending) return;
    if (
      pending.direction === "up" &&
      (!isSafeBoundary() || nowMs < pending.eligibleAt)
    ) return;
    const nextIndex = pending.targetIndex;
    pending = undefined;
    if (nextIndex === ladderIndex) return;
    ladderIndex = nextIndex;
    lastScaleChangeAt = nowMs;
    slowWindowsAtLowest = 0;
    clearWindows();
    emit();
  };

  const sharpenLater = () => {
    sharpenTimer ??= timers.setTimeout(() => {
      sharpenTimer = undefined;
      if (gestures.size > 0) return;
      const wasStill = still;
      const hadFloor = interactionFloor;
      interactionFloor = false;
      still = playbacks.size === 0;
      if (hadFloor || still !== wasStill) emit();
    }, INTERACTION_SHARPEN_DELAY_MS);
  };

  return {
    snapshot,
    setAvailableCap(cap) {
      const next = Number.isFinite(cap) && cap > 0
        ? cap
        : Number.POSITIVE_INFINITY;
      if (next === availableCap) return;
      availableCap = next;
    },
    recordSubmission(submittedAtMs) {
      if (!Number.isFinite(submittedAtMs)) return;
      applyPendingAtBoundary(submittedAtMs);
      if (previousSubmissionAt === undefined) {
        previousSubmissionAt = submittedAtMs;
        lastScaleChangeAt ??= submittedAtMs;
        return;
      }
      const interval = submittedAtMs - previousSubmissionAt;
      previousSubmissionAt = submittedAtMs;
      if (!(interval > 0)) return;
      if (interval > 200) {
        if (interval <= SLOW_PREVIEW_MAX_STALL_MS) noteLowestRungWindow(true);
        queueSevereDown();
        applyPendingAtBoundary(submittedAtMs);
        return;
      }
      badWindow.push(interval);
      goodWindow.push(interval);
      const isBad = isBadWindow(badWindow);
      // Not at the lowest rung: a window there tells lasting slowness from a hitch, and that takes its time.
      const isCertain = isBad && ladderIndex > 0 &&
        badWindow.reduce((sum, ms) => sum + ms, 0) >= HIGH_RESOLUTION_ADAPTATION_RULES.certainlyBadAfterMs;
      if (isCertain || badWindow.length === BAD_WINDOW_SIZE) {
        badWindow = [];
        noteLowestRungWindow(isBad);
        if (isBad) {
          queueDown(1);
          applyPendingAtBoundary(submittedAtMs);
          return;
        }
      }
      if (goodWindow.length === GOOD_WINDOW_SIZE) {
        const sorted = [...goodWindow].sort((a, b) => a - b);
        const isGood =
          percentile(sorted, 0.95) <=
            HIGH_RESOLUTION_ADAPTATION_RULES.goodP95MaxMs &&
          goodWindow.every(
            (value) =>
              value <= HIGH_RESOLUTION_ADAPTATION_RULES.goodIntervalMaxMs,
          );
        goodWindow = [];
        consecutiveGoodWindows = isGood ? consecutiveGoodWindows + 1 : 0;
        const nextLadderCap = HIGH_RESOLUTION_SCALE_LADDER[ladderIndex + 1];
        if (
          consecutiveGoodWindows >=
            HIGH_RESOLUTION_ADAPTATION_RULES.goodWindowsPerUpshift &&
          nextLadderCap !== undefined &&
          nextLadderCap <= availableCap
        ) {
          pending = {
            direction: "up",
            targetIndex: ladderIndex + 1,
            eligibleAt: (lastScaleChangeAt ?? submittedAtMs) + UPSHIFT_COOLDOWN_MS,
          };
          applyPendingAtBoundary(submittedAtMs);
        }
      }
    },
    resetSubmissionWindow() {
      previousSubmissionAt = undefined;
      clearWindows();
      slowWindowsAtLowest = 0;
    },
    recordContextLoss() {
      lastScaleChangeAt = previousSubmissionAt ?? lastScaleChangeAt;
      pending = undefined;
      const changed = ladderIndex !== 0;
      ladderIndex = 0;
      slowWindowsAtLowest = 0;
      clearWindows();
      previousSubmissionAt = undefined;
      if (changed) emit();
    },
    setGestureActive(owner, active) {
      if (active) gestures.add(owner);
      else gestures.delete(owner);
      if (gestures.size > 0) {
        if (sharpenTimer !== undefined) {
          timers.clearTimeout(sharpenTimer);
          sharpenTimer = undefined;
        }
        if (!interactionFloor) {
          interactionFloor = true;
          still = false;
          emit();
        }
        return;
      }
      if (interactionFloor) sharpenLater();
    },
    setPlaybackActive(owner, active) {
      if (active) playbacks.add(owner);
      else playbacks.delete(owner);
      if (playbacks.size > 0) {
        if (!still) return;
        still = false;
        emit();
      } else if (!still && gestures.size === 0) sharpenLater();
    },
    setTopologyBuildActive(owner, active) {
      if (active) topologyBuilds.add(owner);
      else topologyBuilds.delete(owner);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeSlowPreview(listener) {
      slowPreviewListeners.add(listener);
      return () => slowPreviewListeners.delete(listener);
    },
  };
};

// One browser-session authority shared by the Puppet and Foundry engines.
export const highResolutionSessionController =
  createAdaptiveHighResolutionController();

/** The pixel ratio to draw with now: all the screen has while the picture stands still, the preset's while it moves. */
export const currentPixelRatioCap = (
  policy: Pick<RenderPerformancePolicy, "preset" | "pixelRatioCap" | "stillPixelRatioCap">,
  { still, requestedCap, availableCap }: AdaptiveHighResolutionSnapshot,
) => {
  if (still) return Math.min(policy.stillPixelRatioCap, availableCap);
  return policy.preset === "high" ? requestedCap : policy.pixelRatioCap;
};
