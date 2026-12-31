import * as THREE from "three";

import type {
  MechanismConfig,
  PhysicalKitSettings,
  Point,
} from "../../../types";
import { boardToScene, SCENE_VIEW } from "../../../utils/coordinates";
import { mechanismTracePointForState } from "../../../utils/kinematics";
import { PART_COLORS, type MechanismPart } from "../../../utils/mechanismParts";
import type { MechanismPreviewSimulation } from "../../../utils/mechanismPreview";
import type { AssemblySceneFrame } from "../../../utils/assemblySceneFrame";
import {
  cachedThreeResource,
  collectThreeObjectResourceUsage,
  pruneUnusedThreeResourceCache,
} from "../../../utils/threeResourceKit";
import type { RepeatedGeometryPolicy } from "../../../utils/renderPerformancePolicy";
import {
  FOUNDRY_CACHE_MARKER,
  disposeFoundryThreeObject,
  pointToThree,
} from "./foundryThreeParts";
import { FoundryThreeObjectPool } from "./foundryThreeObjectPool";
import { ACTION_COLORS } from "../../../utils/sceneColors";

export type FoundryAssemblySceneFrame = AssemblySceneFrame;

type FoundryAssemblySceneOverlayOptions = {
  root: THREE.Group;
  frame?: AssemblySceneFrame;
  mechanism: MechanismConfig;
  simulation: MechanismPreviewSimulation;
  kit: PhysicalKitSettings;
  /** The front of the longest pin, and of the character where it stays still. */
  topZ: number;
  pathPoints: Point[];
  resourcePolicy: RepeatedGeometryPolicy;
};

const ACTIVE_COLOR = ACTION_COLORS.base;
const BOARD_COLOR = "#124ca9";
const BOARD_SURFACE_COLOR = "#e9f2ff";
const FLOATING_COLOR = "#9ab9eb";
const FOUNDRY_PREVIEW_WIDTH = 360;
const FOUNDRY_PREVIEW_HEIGHT = 240;
const SCENE_TO_FOUNDRY_SCALE = Math.min(
  FOUNDRY_PREVIEW_WIDTH / SCENE_VIEW.width,
  FOUNDRY_PREVIEW_HEIGHT / SCENE_VIEW.height,
);

/** The parts that the step is about stand out; while the whole mechanism is tried out, none of them does. */
export const assemblyPartColor = (frame: AssemblySceneFrame | undefined, part: MechanismPart) =>
  frame?.kind === "mechanism" && frame.motion !== "scrub_time" &&
  frame.visibleParts.some(({ active, partId }) => active && partId === part.id)
    ? ACTIVE_COLOR
    : PART_COLORS[part.kind];

const boardCoordToScenePoint = (
  coord: string,
  kit: PhysicalKitSettings,
): Point | null => {
  const match = /^([A-Z])([1-9]|1[0-5])$/i.exec(coord.trim());
  if (!match) return null;
  const col = match[1].toUpperCase().charCodeAt(0) - 65;
  const row = Number(match[2]) - 1;
  if (col < 0 || row < 0 || col >= kit.boardCells || row >= kit.boardCells)
    return null;
  return boardToScene(col, row, kit);
};

const boardCoordToPreviewPoint = (
  coord: string,
  kit: PhysicalKitSettings,
  mechanism: MechanismConfig,
  simulation: MechanismPreviewSimulation,
): Point | null => {
  const scenePoint = boardCoordToScenePoint(coord, kit);
  if (!scenePoint) return null;
  const origin = {
    x: mechanism.anchorX ?? 0,
    y: mechanism.anchorY ?? 0,
  };
  return {
    x: simulation.state.p1.x + (scenePoint.x - origin.x) * simulation.scale,
    y: simulation.state.p1.y - (scenePoint.y - origin.y) * simulation.scale,
  };
};

const scenePointToPreviewPoint = (point: Point): Point => ({
  x: FOUNDRY_PREVIEW_WIDTH / 2 + point.x * SCENE_TO_FOUNDRY_SCALE,
  y: FOUNDRY_PREVIEW_HEIGHT / 2 - point.y * SCENE_TO_FOUNDRY_SCALE,
});

const boardPreviewPoints = (kit: PhysicalKitSettings) => {
  const points: Point[] = [];
  for (let row = 0; row < kit.boardCells; row += 1) {
    for (let col = 0; col < kit.boardCells; col += 1) {
      points.push(scenePointToPreviewPoint(boardToScene(col, row, kit)));
    }
  }
  return points;
};

type FoundryAssemblyOverlayRuntime = {
  overlay: THREE.Group;
  pool: FoundryThreeObjectPool;
  geometryCache: Map<string, THREE.BufferGeometry>;
  materialCache: Map<string, THREE.Material>;
  resourcePolicy: RepeatedGeometryPolicy;
};

const overlayRuntimes = new WeakMap<THREE.Group, FoundryAssemblyOverlayRuntime>();

const overlayRuntime = (
  root: THREE.Group,
  resourcePolicy: RepeatedGeometryPolicy,
) => {
  const existing = overlayRuntimes.get(root);
  if (existing) return existing;
  const overlay = new THREE.Group();
  overlay.name = "assembly-scene-contract-overlay";
  root.add(overlay);
  const runtime: FoundryAssemblyOverlayRuntime = {
    overlay,
    pool: new FoundryThreeObjectPool(
      overlay,
      disposeFoundryThreeObject,
      resourcePolicy.maxPoolEntries,
    ),
    geometryCache: new Map(),
    materialCache: new Map(),
    resourcePolicy,
  };
  overlayRuntimes.set(root, runtime);
  return runtime;
};

const pruneOverlayResourceCaches = (
  runtime: FoundryAssemblyOverlayRuntime,
) => {
  if (
    runtime.geometryCache.size <=
      runtime.resourcePolicy.maxGeometryCacheEntries &&
    runtime.materialCache.size <=
      runtime.resourcePolicy.maxMaterialCacheEntries
  )
    return;
  const usage = collectThreeObjectResourceUsage(runtime.overlay);
  pruneUnusedThreeResourceCache(
    runtime.geometryCache,
    usage.geometries,
    runtime.resourcePolicy.maxGeometryCacheEntries,
  );
  pruneUnusedThreeResourceCache(
    runtime.materialCache,
    usage.materials,
    runtime.resourcePolicy.maxMaterialCacheEntries,
  );
};

const cachedGeometry = <T extends THREE.BufferGeometry>(
  runtime: FoundryAssemblyOverlayRuntime,
  key: string,
  create: () => T,
) =>
  cachedThreeResource(
    runtime.geometryCache,
    key,
    create,
    FOUNDRY_CACHE_MARKER,
  );

const cachedMaterial = <T extends THREE.Material>(
  runtime: FoundryAssemblyOverlayRuntime,
  key: string,
  create: () => T,
) =>
  cachedThreeResource(
    runtime.materialCache,
    key,
    create,
    FOUNDRY_CACHE_MARKER,
  );

const mattMaterial = (
  runtime: FoundryAssemblyOverlayRuntime,
  color: string,
  opacity = 0.92,
) =>
  cachedMaterial(runtime, `matt:${color}:${opacity.toFixed(2)}`, () =>
    new THREE.MeshLambertMaterial({
      color,
      transparent: opacity < 1,
      opacity,
      depthWrite: opacity > 0.5,
    }),
  );

const lineMaterial = (
  runtime: FoundryAssemblyOverlayRuntime,
  opacity: number,
) =>
  cachedMaterial(runtime, `line:${ACTIVE_COLOR}:${opacity.toFixed(2)}`, () =>
    new THREE.LineBasicMaterial({
      color: ACTIVE_COLOR,
      transparent: true,
      opacity,
    }),
  );

const addAssemblyBoardSurface = (
  runtime: FoundryAssemblyOverlayRuntime,
  kit: PhysicalKitSettings,
  z: number,
) => {
  const topologyKey = `${kit.boardCells}:${kit.gridPitchMm}:${kit.sheetWidthMm}:${kit.sheetHeightMm}:${z}`;
  runtime.pool.acquire("board", topologyKey, () => {
    const points = boardPreviewPoints(kit);
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const pitch =
      kit.boardCells > 1
        ? Math.abs(
            scenePointToPreviewPoint(boardToScene(1, 0, kit)).x -
              scenePointToPreviewPoint(boardToScene(0, 0, kit)).x,
          )
        : 0;
    const minX = Math.min(...xs) - pitch / 2;
    const maxX = Math.max(...xs) + pitch / 2;
    const minY = Math.min(...ys) - pitch / 2;
    const maxY = Math.max(...ys) + pitch / 2;
    const center = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
    const board = new THREE.Group();
    board.name = "assembly-15x15-board-surface";
    board.userData.assemblyBoardSurface = "15x15-hole-board";
    board.userData.assemblyBoardHoleCount = kit.boardCells * kit.boardCells;
    board.userData.assemblyBoardZ = z;
    const plateKey = `board-plate:${((maxX - minX) / 18).toFixed(3)}:${((maxY - minY) / 18).toFixed(3)}`;
    const plate = new THREE.Mesh(
      cachedGeometry(
        runtime,
        plateKey,
        () => new THREE.BoxGeometry((maxX - minX) / 18, (maxY - minY) / 18, 0.04),
      ),
      mattMaterial(runtime, BOARD_SURFACE_COLOR, 0.36),
    );
    plate.name = "assembly-board-z0-plate";
    plate.position.copy(pointToThree(center, z - 0.03));
    board.add(plate);
    const holeGeometry = cachedGeometry(
      runtime,
      "board-hole:0.08:0.012:6:18",
      () => new THREE.TorusGeometry(0.08, 0.012, 6, 18),
    );
    const holeMaterial = mattMaterial(runtime, BOARD_COLOR, 0.54);
    if (points.length >= runtime.resourcePolicy.instancingThreshold) {
      const holes = new THREE.InstancedMesh(
        holeGeometry,
        holeMaterial,
        points.length,
      );
      holes.name = "assembly-board-z0-holes-instanced";
      holes.userData.assemblyBoardHoleCount = points.length;
      holes.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      const transform = new THREE.Object3D();
      points.forEach((point, index) => {
        transform.position.copy(pointToThree(point, z + 0.02));
        transform.updateMatrix();
        holes.setMatrixAt(index, transform.matrix);
      });
      holes.instanceMatrix.needsUpdate = true;
      board.add(holes);
    } else {
      points.forEach((point) => {
        const hole = new THREE.Mesh(holeGeometry, holeMaterial);
        hole.name = "assembly-board-z0-hole";
        hole.position.copy(pointToThree(point, z + 0.02));
        board.add(hole);
      });
    }
    return board;
  });
};

const addMarkerRing = (
  runtime: FoundryAssemblyOverlayRuntime,
  point: Point,
  z: number,
  material: THREE.Material,
  radius = 0.28,
) => {
  const geometryKey = `marker:${radius.toFixed(3)}`;
  const { object: ring } = runtime.pool.acquire("marker", geometryKey, () =>
    new THREE.Mesh(
      cachedGeometry(runtime, geometryKey, () =>
        new THREE.TorusGeometry(radius, 0.035, 8, 32),
      ),
      material,
    ),
  );
  ring.name = "assembly-board-ring";
  ring.material = material;
  ring.position.copy(pointToThree(point, z));
};

const NAME_PX = { width: 128, height: 64 };
/** The name of a hole beside its ring, as the sentence of the step has it. */
const addHoleName = (runtime: FoundryAssemblyOverlayRuntime, name: string, point: Point, z: number) => {
  const { object: sign } = runtime.pool.acquire("hole-name", `hole-name:${name}`, () => {
    const canvas = Object.assign(document.createElement("canvas"), NAME_PX);
    const context = canvas.getContext("2d")!;
    Object.assign(context, {
      font: `800 46px ${getComputedStyle(document.body).fontFamily}`, textAlign: "center", textBaseline: "middle",
      lineWidth: 12, lineJoin: "round", strokeStyle: "#ffffff", fillStyle: BOARD_COLOR,
    });
    context.strokeText(name, NAME_PX.width / 2, NAME_PX.height / 2);
    context.fillText(name, NAME_PX.width / 2, NAME_PX.height / 2);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    // A part in front does not hide it, and it faces whoever looks. The build leaves out the shader of a sprite.
    const board = new THREE.Mesh(
      cachedGeometry(runtime, "hole-name", () => new THREE.PlaneGeometry(1.3, 0.65)),
      new THREE.MeshBasicMaterial({ map, transparent: true, depthTest: false }),
    );
    board.onBeforeRender = (_renderer, _scene, camera) => {
      board.quaternion.copy(camera.quaternion);
      board.updateMatrixWorld();
    };
    return board;
  });
  sign.name = "assembly-hole-name";
  sign.renderOrder = 10;
  sign.position.copy(pointToThree(point, z)).add(new THREE.Vector3(-0.85, 0.1, 0));
};

const addVerticalGuide = (
  runtime: FoundryAssemblyOverlayRuntime,
  point: Point,
  bottomZ: number,
  topZ: number,
  material: THREE.Material,
) => {
  const height = Math.max(0.24, topZ - bottomZ);
  const { object: guide } = runtime.pool.acquire("guide", "guide:unit", () =>
    new THREE.Mesh(
      cachedGeometry(runtime, "guide:unit", () =>
        new THREE.CylinderGeometry(0.035, 0.035, 1, 16),
      ),
      material,
    ),
  );
  guide.name = "assembly-z-guide";
  guide.material = material;
  guide.rotation.x = Math.PI / 2;
  guide.scale.set(1, height, 1);
  guide.position.copy(pointToThree(point, bottomZ + height / 2));
};

const addTravelLine = (
  runtime: FoundryAssemblyOverlayRuntime,
  start: Point,
  end: Point,
  z: number,
  material: THREE.Material,
) => {
  const points = [
    pointToThree(start, z + 0.72),
    pointToThree(end, z + 0.08),
  ];
  const { object: line } = runtime.pool.acquire("travel-line", "line:2", () =>
    new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), material),
  );
  const position = line.geometry.getAttribute("position");
  points.forEach((point, index) => position.setXYZ(index, point.x, point.y, point.z));
  position.needsUpdate = true;
  line.geometry.computeBoundingSphere();
  line.material = material;
  line.name = "assembly-travel-line";
};

export const disposeFoundryAssemblyOverlayRuntime = (root: THREE.Group) => {
  const runtime = overlayRuntimes.get(root);
  if (!runtime) return;
  runtime.overlay.removeFromParent();
  disposeFoundryThreeObject(runtime.overlay);
  runtime.geometryCache.forEach((geometry) => geometry.dispose());
  runtime.materialCache.forEach((material) => material.dispose());
  runtime.geometryCache.clear();
  runtime.materialCache.clear();
  overlayRuntimes.delete(root);
};

export const renderFoundryAssemblySceneOverlay = ({
  root,
  frame,
  mechanism,
  simulation,
  kit,
  topZ,
  pathPoints,
  resourcePolicy,
}: FoundryAssemblySceneOverlayOptions): boolean => {
  const existing = overlayRuntimes.get(root);
  if (!frame && !existing) return false;
  const runtime = existing ?? overlayRuntime(root, resourcePolicy);
  runtime.pool.beginFrame();
  const topologyRevisionBefore = runtime.pool.topologyRevision;
  runtime.overlay.visible = Boolean(frame);
  if (!frame) {
    runtime.pool.endFrame();
    pruneOverlayResourceCaches(runtime);
    return runtime.pool.topologyRevision !== topologyRevisionBefore;
  }
  runtime.overlay.userData.assemblyFrameVersion = frame.version;
  runtime.overlay.userData.assemblyMotion = frame.motion;
  runtime.overlay.userData.assemblyBoardMode = frame.boardMode;

  const boardMaterial = mattMaterial(runtime, BOARD_COLOR, 0.9);
  const floatingMaterial = mattMaterial(runtime, FLOATING_COLOR, 0.45);
  const travelMaterial = lineMaterial(runtime, 0.72);

  const zTop = topZ + 0.2;
  const zBottom = 0;
  const boardSurfaceZ = 0;
  if (frame.boardMode !== "hidden") {
    addAssemblyBoardSurface(runtime, kit, boardSurfaceZ);
  }
  const activePoints: Array<Point & { name?: string }> =
    frame.kind === "character"
      ? (frame.activeScenePoints ?? []).map(scenePointToPreviewPoint)
      : frame.activeBoardCoords
          .flatMap((coord) => {
            const point = boardCoordToPreviewPoint(coord, kit, mechanism, simulation);
            return point ? [{ ...point, name: coord }] : [];
          });
  const joint = frame.joint
    ? mechanismTracePointForState(mechanism.type, simulation.state, frame.joint)
    : undefined;
  const floatingPoints =
    frame.kind === "character"
      ? (frame.floatingReferencePoints ?? []).map(scenePointToPreviewPoint)
      : joint
        ? [joint]
        : frame.floatingReferenceCoords
            .map((coord) => boardCoordToPreviewPoint(coord, kit, mechanism, simulation))
            .filter((point): point is Point => Boolean(point));

  activePoints.forEach((point) => {
    addMarkerRing(runtime, point, zTop, boardMaterial, 0.34);
    addVerticalGuide(runtime, point, zBottom, zTop, boardMaterial);
    if (point.name) addHoleName(runtime, point.name, point, zTop);
  });
  floatingPoints.forEach((point) =>
    addMarkerRing(runtime, point, zTop + 0.06, floatingMaterial, 0.24),
  );

  const travelTargets = activePoints.length
    ? activePoints
    : [joint ?? simulation.state.p1];
  if (frame.motion === "explode_z") {
    travelTargets.forEach((point) =>
      addVerticalGuide(
        runtime,
        point,
        zBottom,
        zTop + 0.5 * frame.progress,
        boardMaterial,
      ),
    );
  } else if (frame.motion === "connect_travel_xy") {
    travelTargets.forEach((point) =>
      addTravelLine(
        runtime,
        {
          x: point.x - 42 * (1 - frame.progress),
          y: point.y - 26 * (1 - frame.progress),
        },
        point,
        zTop,
        travelMaterial,
      ),
    );
  } else if (frame.motion === "scrub_time" && pathPoints.length >= 2) {
    const points = pathPoints.map((point) =>
      pointToThree(point, zTop + 0.22),
    );
    const { object: path } = runtime.pool.acquire(
      "scrub-path",
      `path:${points.length}`,
      () =>
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(points),
          lineMaterial(runtime, 0.58),
        ),
    );
    const position = path.geometry.getAttribute("position");
    points.forEach((point, index) =>
      position.setXYZ(index, point.x, point.y, point.z),
    );
    position.needsUpdate = true;
    path.geometry.computeBoundingSphere();
    path.material = lineMaterial(runtime, 0.58);
    path.name = "assembly-scrub-path";
  }
  runtime.pool.endFrame();
  pruneOverlayResourceCaches(runtime);
  return runtime.pool.topologyRevision !== topologyRevisionBefore;
};
