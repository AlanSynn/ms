import type { FoundryCamera, FoundryViewPreset } from "../../../utils/foundryCamera";
import type { LookFrom } from "../../shell/CanvasBar";

/** The sides from which the 3D view of a mechanism can be seen. From the front it is 2D. */
export const foundryLooks = (
  camera: FoundryCamera,
  look: (preset: Exclude<FoundryViewPreset, "custom">) => void,
): LookFrom[] => (["iso", "side", "top"] as const).map((preset) => ({
  label: { iso: "Corner", side: "Side", top: "Top" }[preset],
  on: camera.preset === preset,
  look: () => look(preset),
}));
