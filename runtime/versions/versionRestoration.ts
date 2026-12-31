import type { ProjectState } from '../../types';
import { invalidateMechanismPathFit } from '../../utils/project';
import { mechanismPathFitIsUsable } from '../../utils/motion';
import { restoreAuthoredSettings } from './versionPolicy';

export const restoredProjectState = (current: ProjectState, selected: ProjectState, now: number): ProjectState => {
  // What is selected now stays selected if the version has it. Otherwise it is what the version opens with.
  const { selectedPartId: partId, selectedSceneObjectId: objectId } = current;
  const from = (partId && selected.parts[partId]) || (objectId && selected.sceneObjects[objectId]) ? current : selected;
  const restored: ProjectState = {
    ...selected,
    revision: Math.max(current.revision ?? 0, selected.revision ?? 0) + 1,
    metadata: { ...selected.metadata, id: current.metadata.id, updatedAt: new Date(now).toISOString() },
    settings: restoreAuthoredSettings(current.settings, selected.settings),
    selectedPartId: from.selectedPartId && selected.parts[from.selectedPartId] ? from.selectedPartId : undefined,
    selectedPathId: from.selectedPathId && selected.paths[from.selectedPathId] ? from.selectedPathId : undefined,
    selectedSceneObjectId: from.selectedSceneObjectId && selected.sceneObjects[from.selectedSceneObjectId] ? from.selectedSceneObjectId : undefined,
    selectedMechanismId: selected.mechanisms.some(item => item.id === current.selectedMechanismId) ? current.selectedMechanismId : undefined,
    processing: { stage: 'ready', progress: 100, message: 'Version restored' },
    lastExport: undefined,
    lastFoundryExport: undefined,
  };
  restored.mechanisms = restored.mechanisms.map(mechanism => mechanismPathFitIsUsable(restored, mechanism) ? mechanism : invalidateMechanismPathFit(mechanism));
  return restored;
};
