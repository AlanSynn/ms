import type { KitBuildV1 } from "../../../utils/kitBuild";

const holes = (noun: string, labels: ReadonlyArray<string | number>) =>
  `${noun} ${labels.length === 1 ? "hole" : "holes"} ${labels.join(", ")}`;

/**
 * Where a kit build sits, for the Blueprint motion card and Build spot (docs/kit-pilot.md): the
 * ground-beam holes it uses, or the board holes of its fixed pivots and gears. A build that is
 * blocked or has nothing placed yet names the kit instead, never a MotionCraft board hole.
 */
export const kitSpotLine = (build: KitBuildV1) => {
  if (build.blockers.length) return build.kit.name;
  const ground = build.ground;
  if (ground?.kind === "beam" && ground.usedHoles.length) return holes("Ground-beam", ground.usedHoles);
  if (ground?.kind === "board") {
    const placed = [...build.joints.filter((joint) => joint.role === "ground"), ...build.gears];
    const labels = [...new Set(placed.flatMap((item) => (item.boardHole ? [item.boardHole] : [])))];
    if (labels.length) return holes("Board", labels);
  }
  return build.kit.name;
};
