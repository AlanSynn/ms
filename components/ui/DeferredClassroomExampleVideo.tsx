import { part } from "./part";
import { Suspense } from "react";

import type { ClassroomMechanismUseExample } from "../../utils/classroomContent";

const LazyClassroomExampleVideo = part(async () => (await import("./ClassroomExampleVideo")).ClassroomExampleVideo,
  { appears: () => true });

export const DeferredClassroomExampleVideo = ({
  example,
  showQuestion,
}: {
  example?: ClassroomMechanismUseExample;
  showQuestion?: boolean;
}) => (
  <Suspense fallback={null}>
    <LazyClassroomExampleVideo example={example} showQuestion={showQuestion} />
  </Suspense>
);
