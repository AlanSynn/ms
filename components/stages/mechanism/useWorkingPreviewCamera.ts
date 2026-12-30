import { useEffect, useMemo, useRef, useState, type PointerEventHandler, type WheelEventHandler } from 'react';
import { useKept } from '../../../hooks/useKept';
import { FOUNDRY_VIEW_PRESETS, clampFoundryPitch, foundryCameraDistance, type FoundryCamera, type FoundryViewPreset } from '../../../utils/foundryCamera';
import { clampWorkingPreviewZoom, type WorkingPreviewFit } from '../../../utils/workingPreviewCamera';
import { beginTouchPinch, moveTouchPinch, type TouchPinch } from '../../../runtime/interactions/touchInput';
import { highResolutionSessionController } from '../../../runtime/render/adaptiveHighResolutionController';
import { createTransientValueController } from '../../../runtime/render/transientValueController';

const CORNER: FoundryCamera = { ...FOUNDRY_VIEW_PRESETS.iso, preset: 'iso', pan: { x: 0, y: 0 } };
/** The whole work is seen a little more from the front than a mechanism alone. */
const WORK: FoundryCamera = { ...CORNER, yaw: -24, pitch: 18 };
const HALF_FIELD_OF_VIEW = Math.tan((38 / 2) * Math.PI / 180);

type Gesture = 'orbit' | 'zoom' | 'pan';

/**
 * The view of a mechanism in 3D, for every step that shows one: Project and Design share theirs, Foundry and Assembly have
 * their own. The first time a view opens it frames the work, and later it is as somebody left it. While something else has
 * the pointer (`busy`), such as a handle that another finger drags, the view stays where it is.
 */
export const useWorkingPreviewCamera = (viewKey: string, scope: 'content' | 'mechanism' = 'content', busy?: () => boolean) => {
  const [kept, setCamera] = useKept<FoundryCamera | undefined>(viewKey, undefined);
  const camera = kept ?? (scope === 'content' ? WORK : CORNER);
  const [fitRequest, setFitRequest] = useState<WorkingPreviewFit | undefined>(() => kept ? undefined : { id: 0, scope });
  const requestFit = (fitScope: WorkingPreviewFit['scope'] = scope) =>
    setFitRequest(previous => ({ id: (previous?.id ?? 0) + 1, scope: fitScope }));
  const framedKey = useRef(viewKey);
  useEffect(() => {
    if (framedKey.current === viewKey) return;
    framedKey.current = viewKey;
    if (!kept) requestFit();
  }, [viewKey]);

  const [gesture, setGesture] = useState<Gesture | null>(null);
  const startRef = useRef<{
    pointerId: number; pointerType: string; x: number; y: number; lastX: number; lastY: number;
    camera: FoundryCamera; mode: Gesture; pinch?: TouchPinch;
  } | null>(null);
  const owner = useRef<object>({});
  const transientCamera = useMemo(() => createTransientValueController<FoundryCamera>({
    onActiveChange: (active) => {
      if (active) highResolutionSessionController.resetSubmissionWindow();
      highResolutionSessionController.setGestureActive(owner.current, active);
    },
  }), []);
  useEffect(() => () => transientCamera.dispose(), [transientCamera]);

  const setCameraPreset = (preset: Exclude<FoundryViewPreset, 'custom'>) => {
    setCamera({ ...camera, ...FOUNDRY_VIEW_PRESETS[preset], preset });
    requestFit();
  };
  /** 2D stays 2D while it moves or comes closer. Only a turn leaves the angle. */
  const moved = (from: FoundryCamera, zoom: number, pan = from.pan): FoundryCamera =>
    ({ ...from, zoom: clampWorkingPreviewZoom(zoom), pan, preset: from.preset === 'front' ? 'front' : 'custom' });
  const zoomBy = (factor: number) => setCamera(moved(camera, camera.zoom * factor));
  /** What was under the finger stays under it. */
  const panned = (from: FoundryCamera, dx: number, dy: number, height: number) => {
    const scale = 2 * HALF_FIELD_OF_VIEW * foundryCameraDistance(from) / Math.max(1, height);
    return { x: (from.pan?.x ?? 0) - dx * scale, y: (from.pan?.y ?? 0) + dy * scale };
  };

  const onPointerDown: PointerEventHandler<HTMLDivElement> = event => {
    if ((event.button !== 0 && event.button !== 1 && event.button !== 2) || busy?.()) return;
    const active = startRef.current;
    if (active && active.pointerId !== event.pointerId && event.currentTarget.hasPointerCapture(active.pointerId)) {
      event.preventDefault();
      // A second finger makes a pinch out of a turn or a move. A mouse, a pen or a third finger changes nothing.
      const pinch = !active.pinch && active.pointerType === 'touch' && event.pointerType === 'touch'
        ? beginTouchPinch({ pointerId: active.pointerId, clientX: active.lastX, clientY: active.lastY }, event) : null;
      if (!pinch) return;
      startRef.current = { ...active, pinch, camera: transientCamera.current() ?? active.camera };
      setGesture('zoom');
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    const mode = event.altKey ? 'zoom'
      : event.shiftKey || event.button !== 0 || camera.preset === 'front' ? 'pan' : 'orbit';
    startRef.current = { pointerId: event.pointerId, pointerType: event.pointerType, x: event.clientX, y: event.clientY,
      lastX: event.clientX, lastY: event.clientY, camera, mode };
    transientCamera.begin(camera);
    setGesture(mode);
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove: PointerEventHandler<HTMLDivElement> = event => {
    const start = startRef.current;
    if (!start) return;
    const height = event.currentTarget.clientHeight;
    const from = start.camera;
    if (start.pinch) {
      const step = moveTouchPinch(start.pinch, event);
      if (!step) return;
      event.preventDefault();
      const zoom = clampWorkingPreviewZoom(from.zoom * step.scale);
      transientCamera.update(moved(from, zoom, panned({ ...from, zoom }, step.pan.x, step.pan.y, height)));
      return;
    }
    if (start.pointerId !== event.pointerId) return;
    event.preventDefault();
    start.lastX = event.clientX;
    start.lastY = event.clientY;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    transientCamera.update(start.mode === 'zoom' ? moved(from, from.zoom * (1 - dy * 0.006))
      : start.mode === 'pan' ? moved(from, from.zoom, panned(from, dx, dy, height))
        : { ...from, yaw: from.yaw + dx * 0.38, pitch: clampFoundryPitch(from.pitch + dy * 0.28), preset: 'custom' });
  };
  const onPointerUp: PointerEventHandler<HTMLDivElement> = event => {
    const start = startRef.current;
    const ids: readonly number[] = start ? start.pinch?.ids ?? [start.pointerId] : [];
    if (!ids.includes(event.pointerId)) return;
    // Lifting either finger ends a pinch. The one that still rests does nothing until it lifts too.
    const finalCamera = transientCamera.finish();
    startRef.current = null;
    setGesture(null);
    if (finalCamera) setCamera(finalCamera);
    ids.forEach(id => { if (event.currentTarget.hasPointerCapture(id)) event.currentTarget.releasePointerCapture(id); });
  };
  const onWheel: WheelEventHandler<HTMLDivElement> = event => {
    event.preventDefault();
    event.stopPropagation();
    zoomBy(event.deltaY < 0 ? 1.1 : 0.9);
  };
  return {
    camera, setCameraPreset, requestFit, zoomBy,
    /** A handle on the picture asks this before it takes a finger that turns the view. */
    movingPointerId: () => startRef.current?.pointerId,
    /** What the 3D picture takes from its view. */
    preview: {
      camera, cameraFit: fitRequest, onCameraFit: setCamera, transientCamera,
      isOrbiting: gesture === 'orbit', isZooming: gesture === 'zoom', isPanning: gesture === 'pan',
      onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onWheel,
    },
  };
};
export type MechanismView = ReturnType<typeof useWorkingPreviewCamera>;
