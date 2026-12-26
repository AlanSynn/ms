import { autosaveByteLength, autosaveFingerprint } from "../../utils/autosaveFingerprint";
import { serializeProjectCompact } from "../../utils/projectSerialization";
import type { ProjectState } from "../../types";

/** The bytes a browser backup writes, and what tells two of them apart. */
export const preparedAutosave = (project: ProjectState) => {
  const serialized = serializeProjectCompact(project);
  return { serialized, bytes: autosaveByteLength(serialized), fingerprint: autosaveFingerprint(serialized) };
};
