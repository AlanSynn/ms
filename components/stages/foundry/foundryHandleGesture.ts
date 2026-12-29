import type {
  MechanismConfig,
  PhysicalKitSettings,
  Point,
} from '../../../types';
import { boardToScene, SCENE_PX_PER_MM, sceneToBoard } from '../../../utils/coordinates';
import { FABRICATION_LONGEST_LINKAGE_CELLS } from '../../../utils/fabricationContract';
import type { MechanismPreviewSimulation } from '../../../utils/mechanismPreview';
import type { PlaybackClock } from '../../../runtime/playback/externalPlaybackClock';

export type FoundryGestureHandleId = 'M' | 'A' | 'B' | 'C' | 'D' | 'E';

export type FoundryGestureCommitFrameScheduler = {
  requestFrame(callback: FrameRequestCallback): number;
  cancelFrame(handle: number): void;
};

const browserCommitFrameScheduler: FoundryGestureCommitFrameScheduler = {
  requestFrame: (callback) => requestAnimationFrame(callback),
  cancelFrame: (handle) => cancelAnimationFrame(handle),
};

export const createPostPaintFoundryGestureCommit = <Snapshot>(
  scheduler: FoundryGestureCommitFrameScheduler = browserCommitFrameScheduler,
) => {
  let generation = 0;
  let firstFrame: number | undefined;
  let secondFrame: number | undefined;
  let pendingRelease: (() => void) | undefined;

  const cancelFrames = () => {
    if (firstFrame !== undefined) scheduler.cancelFrame(firstFrame);
    if (secondFrame !== undefined) scheduler.cancelFrame(secondFrame);
    firstFrame = undefined;
    secondFrame = undefined;
  };

  const cancel = () => {
    const hadPendingRelease = pendingRelease !== undefined;
    generation += 1;
    cancelFrames();
    pendingRelease = undefined;
    return hadPendingRelease;
  };

  const schedule = (
    snapshot: Snapshot,
    callbacks: {
      present(snapshot: Snapshot): void;
      commit(snapshot: Snapshot): void;
      release(): void;
    },
  ) => {
    cancel();
    const scheduledGeneration = generation;
    pendingRelease = callbacks.release;
    firstFrame = scheduler.requestFrame(() => {
      if (scheduledGeneration !== generation) return;
      firstFrame = undefined;
      secondFrame = scheduler.requestFrame(() => {
        if (scheduledGeneration !== generation) return;
        secondFrame = undefined;
        const release = pendingRelease;
        pendingRelease = undefined;
        release?.();
      });
    });
    callbacks.present(snapshot);
    callbacks.commit(snapshot);
  };

  return {
    schedule,
    cancel,
    dispose: cancel,
    hasPending: () => pendingRelease !== undefined,
  };
};

/**
 * Draggable Foundry pivots are hinges (DESIGN.md, Hinges), in overlay px: a
 * yellow core of radius 10 with a 2.5px ink ring, inside a white halo of
 * radius 13. The halo is also the press target, 26px across.
 */
export const FOUNDRY_HINGE_HANDLE = {
  coreRadius: 10,
  ringWidth: 2.5,
  haloRadius: 13,
} as const;

/**
 * The draggable handle whose press target holds the pointer. Where neighboring
 * targets overlap, the handle center nearest the pointer wins.
 */
export const nearestFoundryHandle = <Id extends string>(
  handles: readonly { id: Id; screen: Point; draggable: boolean }[],
  pointer: Point,
  hitRadius: number = FOUNDRY_HINGE_HANDLE.haloRadius,
): Id | undefined => {
  let nearest: { id: Id; distance: number } | undefined;
  for (const handle of handles) {
    if (!handle.draggable) continue;
    const distance = Math.hypot(handle.screen.x - pointer.x, handle.screen.y - pointer.y);
    if (distance <= hitRadius && (!nearest || distance < nearest.distance)) {
      nearest = { id: handle.id, distance };
    }
  }
  return nearest?.id;
};

export const shouldCommitFoundryGesture = (
  eventType: string,
  dirty: boolean,
) => dirty && eventType !== 'pointercancel';

export const shouldForceFirstFoundryGestureMove = (dirty: boolean) => !dirty;

export const captureFoundryGesturePlayback = <Simulation>(
  clock: Pick<PlaybackClock, 'getPhase' | 'stop'>,
  sample: (phase: number) => Simulation,
) => {
  const phase = clock.getPhase();
  clock.stop();
  return { phase, simulation: sample(phase) };
};

export const settleExternalFoundryFrame = <Frame>(
  controller: {
    isActive(): boolean;
    cancel(): unknown;
    restoreAndRelease(frame: Frame): void;
  },
  hasRenderedGestureDraft: boolean,
  canonicalFrame: Frame,
) => {
  if (!controller.isActive()) return 'inactive' as const;
  if (hasRenderedGestureDraft) {
    controller.cancel();
    return 'cancelled-for-react-release' as const;
  }
  controller.restoreAndRelease(canonicalFrame);
  return 'restored-canonical' as const;
};

export const retainFoundryGestureAnalysis = <Analysis>(
  gestureActive: boolean,
  retained: { current: Analysis | null },
  calculate: () => Analysis,
) => {
  if (gestureActive && retained.current !== null) return retained.current;
  const analysis = calculate();
  retained.current = analysis;
  return analysis;
};

export const isExpectedFoundryGestureProjectChange = <Snapshot>(
  hasPendingRelease: boolean,
  expectedCommit: Snapshot | null,
  committed: Snapshot,
) =>
  hasPendingRelease &&
  expectedCommit !== null &&
  expectedCommit === committed;

type FoundryHandleGestureInput = {
  mechanism: MechanismConfig;
  handle: FoundryGestureHandleId;
  point: Point;
  simulation: Pick<MechanismPreviewSimulation, 'state' | 'scale'>;
  landing: Point;
  kit: PhysicalKitSettings;
};

export const foundryMechanismForHandleGesture = ({
  mechanism,
  handle,
  point,
  simulation,
  landing,
  kit,
}: FoundryHandleGestureInput): MechanismConfig => {
  const state = simulation.state;
  const scale = Math.max(0.001, simulation.scale);
  const pitch = kit.gridPitchMm * SCENE_PX_PER_MM;
  /** A link between two pins while it is dragged: no shorter than one space and no longer than the longest link. */
  const linkLength = (a: Point, b: Point) =>
    Math.max(pitch, Math.min(FABRICATION_LONGEST_LINKAGE_CELLS * pitch, Math.hypot(a.x - b.x, a.y - b.y) / scale));

  // The drawing's y runs down, the board's up.
  const pointed = {
    x: landing.x + (point.x - state.p1.x) / scale,
    y: landing.y - (point.y - state.p1.y) / scale,
  };
  const holeAt = (wanted: Point) => {
    const board = sceneToBoard(wanted, kit);
    return boardToScene(board.col, board.row, kit);
  };

  if (handle === 'M') {
    const snapped = holeAt(pointed);
    return {
      ...mechanism,
      anchorX: snapped.x,
      anchorY: snapped.y,
      sceneAnchor: snapped,
      transform: {
        ...(mechanism.transform ?? {
          x: snapped.x,
          y: snapped.y,
          rotation: mechanism.groundAngle ?? 0,
          scale: 1,
        }),
        x: snapped.x,
        y: snapped.y,
      },
    };
  }
  if (handle === 'B') return { ...mechanism, crankLength: linkLength(state.p1, point) };
  if (handle === 'D') {
    // A kit's ground beam has holes in one line only, so there D stays in the row or the column of A.
    const alongRow = Math.abs(pointed.x - landing.x) >= Math.abs(pointed.y - landing.y);
    const hole = holeAt(kit.buildKit
      ? alongRow ? { x: pointed.x, y: landing.y } : { x: landing.x, y: pointed.y }
      : pointed);
    const across = hole.x - landing.x;
    const up = hole.y - landing.y;
    if (!across && !up) return mechanism;
    return {
      ...mechanism,
      groundLength: Math.hypot(across, up),
      groundAngle: (Math.atan2(up, across) * 180) / Math.PI,
    };
  }
  if (handle === 'E') {
    // E slides along the coupler, between its two joints.
    const [dx, dy] = [state.j2.x - state.j1.x, state.j2.y - state.j1.y];
    const share = ((point.x - state.j1.x) * dx + (point.y - state.j1.y) * dy) / (dx * dx + dy * dy);
    const distance = Math.max(pitch, Math.min(mechanism.couplerLength - pitch, share * mechanism.couplerLength));
    return { ...mechanism, couplerPointDist: distance };
  }
  return {
    ...mechanism,
    couplerLength: linkLength(state.j1, point),
    rockerLength: linkLength(state.p2, point),
  };
};
