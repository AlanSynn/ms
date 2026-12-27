import { startTransition, useEffect, useState } from "react";

import type { CodeFile } from "../../runtime/onDemand";

/**
 * The component of a 3D view, once its file is here and the step around it is on the screen: building the view takes
 * longer than all the rest. React.lazy would leave the place empty for 300 ms more the first time, even for a file that
 * came long ago.
 */
export const useLaterView = <View,>(load: CodeFile<View>) => {
  const [View, setView] = useState<View>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let frame = 0;
    let wanted = true;
    load().then(
      (view) => { if (wanted) frame = window.requestAnimationFrame(() => startTransition(() => setView(() => view))); },
      () => { if (wanted) setFailed(true); },
    );
    return () => {
      wanted = false;
      window.cancelAnimationFrame(frame);
    };
  }, [attempt]);
  const retry = () => {
    setFailed(false);
    setAttempt((count) => count + 1);
  };
  return { View, failed, retry };
};
