import { part } from "./part";

export const DeferredClassroomExampleVideo = part(async () => (await import("./ClassroomExampleVideo")).ClassroomExampleVideo,
  { appears: () => true });
