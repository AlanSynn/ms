import { useEffect, useState } from 'react';

export type DrawingStatus = 'pending' | 'webgl' | 'restoring' | 'unavailable';

/** A browser that lost the drawing brings it back within a moment, or not at all. */
const RESTORED_AFTER_MS = 8_000;

/**
 * Stands in a view that the browser does not draw. All of them need WebGL, in 2D as in 3D. There is none when graphics
 * acceleration is off, when the browser refuses the computer's graphics chip, or after the chip failed a few times.
 */
export const DrawingNotice = ({ status, testId }: { status: DrawingStatus; testId: string }) => {
  const [isLost, setIsLost] = useState(false);
  useEffect(() => {
    if (status !== 'restoring') return;
    const timer = window.setTimeout(() => setIsLost(true), RESTORED_AFTER_MS);
    return () => { window.clearTimeout(timer); setIsLost(false); };
  }, [status]);
  if (status === 'pending' || status === 'webgl') return null;
  return <div className="three-renderer-status" data-testid={testId} role="status">
    {status === 'restoring' && !isLost ? 'Restoring the view…' : <>
      <strong>This browser cannot draw here</strong>
      <ol>
        <li>Save Project, in the Project menu.</li>
        <li>Close the browser and open it again.</li>
        <li>Still nothing? Turn on graphics acceleration in its settings, or use another browser.</li>
      </ol>
    </>}
  </div>;
};
