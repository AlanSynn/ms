import type {
  PlaybackClock,
  PlaybackClockFrame,
} from './externalPlaybackClock';

type CadencedPlaybackClock = Pick<PlaybackClock, 'getPhase' | 'subscribe'>;

export type CadencedPlaybackSamplerOptions<Frame> = {
  clock: CadencedPlaybackClock;
  sample: (phase: number) => Frame | undefined;
  minFrameIntervalMs: number;
  apply: (frame: Frame, time: number, forced: boolean) => void;
  sampleInitial?: boolean;
  now?: () => number;
};

// A display's frames arrive a fraction of a millisecond early or late. Without this margin a frame that is
// due now would wait for the next one, and the motion would stutter.
export const CADENCE_EARLY_TOLERANCE_MS = 1;

// Drawing every second frame evenly looks smoother than missing frames at random, and it leaves time for
// the student's next touch. So a computer that spends more than half of the interval on a frame gets half
// the rate, until a frame takes less than a third of it.
const HALF_RATE_ABOVE = 1 / 2;
const FULL_RATE_BELOW = 1 / 3;
const COST_SMOOTHING = 0.2;

export const subscribeCadencedPlaybackSampler = <Frame>({
  clock,
  sample,
  minFrameIntervalMs,
  apply,
  sampleInitial = true,
  now = () => performance.now(),
}: CadencedPlaybackSamplerOptions<Frame>) => {
  let lastSampleTime = Number.NEGATIVE_INFINITY;
  let intervalMs = minFrameIntervalMs;
  let costMs = 0;
  const sampleAt = (phase: number, time: number, forced: boolean) => {
    if (
      !forced &&
      time !== 0 &&
      time - lastSampleTime < intervalMs - CADENCE_EARLY_TOLERANCE_MS
    )
      return;
    const startedAt = now();
    const frame = sample(phase);
    if (frame === undefined) return;
    if (
      !forced &&
      Number.isFinite(lastSampleTime) &&
      intervalMs > 0
    ) {
      const elapsedIntervals = Math.max(
        1,
        Math.floor((time - lastSampleTime) / intervalMs),
      );
      lastSampleTime += elapsedIntervals * intervalMs;
    } else {
      lastSampleTime = time;
    }
    apply(frame, time, forced);
    if (forced) return;
    costMs += (now() - startedAt - costMs) * COST_SMOOTHING;
    if (costMs > minFrameIntervalMs * HALF_RATE_ABOVE) intervalMs = minFrameIntervalMs * 2;
    else if (costMs < minFrameIntervalMs * FULL_RATE_BELOW) intervalMs = minFrameIntervalMs;
  };

  if (sampleInitial) sampleAt(clock.getPhase(), 0, true);
  return clock.subscribe((clockFrame: PlaybackClockFrame) => {
    if (!clockFrame.phaseChanged && clockFrame.elapsedMs !== 0) return;
    sampleAt(
      clockFrame.phase,
      clockFrame.time,
      clockFrame.elapsedMs === 0,
    );
  });
};
