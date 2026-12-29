export type PaintFrameScheduler = {
  request: (callback: (time: number) => void) => number;
  cancel: (handle: number) => void;
};

const browserFrames: PaintFrameScheduler = {
  request: (callback) => window.requestAnimationFrame(callback),
  cancel: (handle) => window.cancelAnimationFrame(handle),
};

/**
 * Draws a scene at most once in each frame of the display. Playback and gestures change the scene from inside an
 * animation frame and pass its time, so that their picture belongs to that frame and not to the one after it. React
 * effects and events pass none: they wait for the next frame, where all of them share one picture. So does a change
 * that comes when its frame has a picture already.
 */
export const createFramePainter = (
  paint: (continuous: boolean) => void,
  frames: PaintFrameScheduler = browserFrames,
) => {
  let waiting: number | undefined;
  let paintedFrame: number | undefined;
  let continuous = false;

  const cancel = () => {
    if (waiting !== undefined) frames.cancel(waiting);
    waiting = undefined;
  };
  const paintIn = (frameTime: number) => {
    cancel();
    paintedFrame = frameTime;
    const wasContinuous = continuous;
    continuous = false;
    paint(wasContinuous);
  };

  return {
    /** `isContinuous` marks a picture of the playback, after which the next one is expected at once. */
    request: (isContinuous = false, frameTime?: number) => {
      continuous ||= isContinuous;
      if (frameTime !== undefined && frameTime !== paintedFrame) paintIn(frameTime);
      else waiting ??= frames.request(paintIn);
    },
    cancel,
  };
};

export type FramePainter = ReturnType<typeof createFramePainter>;
