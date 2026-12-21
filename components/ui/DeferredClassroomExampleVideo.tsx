import { lazy, Suspense } from "react";

import type { ClassroomMechanismUseExample } from "../../utils/classroomContent";

const LazyClassroomExampleVideo = lazy(async () => ({
  default: (await import("./ClassroomExampleVideo")).ClassroomExampleVideo,
}));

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
