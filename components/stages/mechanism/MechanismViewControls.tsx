import { ViewControls } from '../../shell/CanvasBar';
import { FOUNDRY_VIEW_PRESETS } from '../../../utils/foundryCamera';
import type { LayerId } from '../../../utils/shownLayers';
import type { MechanismView } from './useWorkingPreviewCamera';

export const MechanismViewControls = ({ view, layers, fullScene = false }: {
  view: MechanismView;
  layers: readonly LayerId[];
  fullScene?: boolean;
}) => <ViewControls
  mode={view.camera.preset === 'front' ? '2d' : '3d'}
  onMode={mode => view.setCameraPreset(mode === '2d' ? 'front' : 'iso')}
  onFit={() => view.requestFit()}
  zoomBy={view.zoomBy}
  layers={layers}
  looks={(['iso', 'side', 'top'] as const).map(preset => ({
    label: FOUNDRY_VIEW_PRESETS[preset].label,
    on: view.camera.preset === preset,
    look: () => view.setCameraPreset(preset),
  }))}
  onFullScene={fullScene ? () => view.requestFit('scene') : undefined}
/>;
