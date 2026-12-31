import * as THREE from "three";
import { disposePartArtMaterial } from "../../../runtime/render/partArtMaterial";
import type { Point } from "../../../types";
import { SCENE_PX_PER_MM } from "../../../utils/coordinates";
import { CARD_MM, type MechanismPart, type PartPlace } from "../../../utils/mechanismParts";
import { cachedThreeResource, disposeThreeObjectGraph } from "../../../utils/threeResourceKit";
import type { FoundryThreeObjectPool } from "./foundryThreeObjectPool";

export const FOUNDRY_CACHE_MARKER = "foundryCached";

export const disposeFoundryThreeObject = (object: THREE.Object3D) =>
  disposeThreeObjectGraph(object, {
    keepGeometry: (geometry) => Boolean(geometry.userData[FOUNDRY_CACHE_MARKER]),
    keepMaterial: (material) => Boolean(material.userData[FOUNDRY_CACHE_MARKER]),
    beforeDisposeMaterial: (material) => {
      if (material.userData[FOUNDRY_CACHE_MARKER]) return;
      if (material.userData.ownedByPartArt) {
        disposePartArtMaterial(material);
        return;
      }
      Object.values(material).forEach((value) => {
        if (value instanceof THREE.Texture) value.dispose();
      });
    },
  });

/** The 3D view has the picture of the simulation at 18 px a unit, with its y up. */
const PX_PER_UNIT = 18;
export const pointToThree = ({ x, y }: Point, z = 0) => new THREE.Vector3((x - 180) / PX_PER_UNIT, (120 - y) / PX_PER_UNIT, z);
/** One millimetre of a part, for its sizes and for its heights. */
export const threeUnitsPerMm = (simulationScale: number) => (SCENE_PX_PER_MM * simulationScale) / PX_PER_UNIT;

const EDGE_COLOR = "#334155";
/** What a later step adds: light enough that only what is there looks built. */
const TRACE_COLOR = "#94a3b8";
const TRACE_OPACITY = 0.12;

const HOLE_CORNERS = 16;
/** The head of a fastener is about this thick, and a pin without a head stands out this far. */
const HEAD_MM = 0.8;
const FLUSH_PIN_MM = 0.2;

const circle = ({ x, y }: Point, radius: number) => Array.from({ length: HOLE_CORNERS }, (_, corner) => {
  const angle = (corner / HOLE_CORNERS) * Math.PI * 2;
  return new THREE.Vector2(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius);
});
/** The outline of a part, and then of everything that is cut out of it. */
const contours = (part: MechanismPart) => [
  ...[part.outlineMm, ...(part.openingMm ? [part.openingMm] : [])].map((points) => points.map(({ x, y }) => new THREE.Vector2(x, y))),
  ...part.holesMm.map((hole) => circle(hole, part.holeMm / 2)),
];

/** A part as it is cut, as thick as the list says. Its back is at 0. */
const partGeometry = (part: MechanismPart) => {
  const [outline, ...openings] = contours(part);
  const shape = new THREE.Shape(outline);
  shape.holes = openings.map((points) => new THREE.Path(points));
  return new THREE.ExtrudeGeometry(shape, { depth: part.thicknessMm, bevelEnabled: false });
};

/** The edges of its front, so that two parts of one color can be told apart. */
const edgeGeometry = (part: MechanismPart) => new THREE.BufferGeometry().setFromPoints(contours(part).flatMap((points) =>
  points.flatMap(({ x, y }, index) => {
    const next = points[(index + 1) % points.length];
    return [new THREE.Vector3(x, y, part.thicknessMm), new THREE.Vector3(next.x, next.y, part.thicknessMm)];
  })));

/** One geometry out of several, so that what moves together is drawn together. */
const joined = (geometries: readonly THREE.BufferGeometry[]) => {
  const whole = new THREE.BufferGeometry();
  for (const name of ["position", "normal"])
    whole.setAttribute(name, new THREE.Float32BufferAttribute(geometries.flatMap((geometry) => Array.from(geometry.getAttribute(name).array)), 3));
  let first = 0;
  whole.setIndex(geometries.flatMap((geometry) => {
    const corners = Array.from(geometry.index!.array, (corner) => corner + first);
    first += geometry.getAttribute("position").count;
    return corners;
  }));
  geometries.forEach((geometry) => geometry.dispose());
  return whole;
};

/** A pin through what it holds, with a head on both ends when it has one. */
const pinGeometry = (pin: MechanismPart, lengthMm: number) => {
  const [head, radius] = [Math.max(...pin.outlineMm.map(({ x }) => x)), pin.holeMm / 2];
  const cylinder = (r: number, from: number, to: number) =>
    new THREE.CylinderGeometry(r, r, to - from, HOLE_CORNERS).rotateX(Math.PI / 2).translate(0, 0, (from + to) / 2);
  return joined(head > radius
    ? [cylinder(head, -HEAD_MM, 0), cylinder(radius, 0, lengthMm), cylinder(head, lengthMm, lengthMm + HEAD_MM)]
    : [cylinder(radius, 0, lengthMm + FLUSH_PIN_MM)]);
};

/** How far the parts are from the board, and how long the pins, while the layers are pulled apart by this much. */
const stackOf = (parts: readonly MechanismPart[], explodeMm: number) => {
  // The first part lies on the board, so its front is as high as each layer is above the one before it.
  const { zMm: gapMm = 0, thicknessMm: lastMm = 0 } = parts[0] ?? {};
  const backMm = (zMm: number) => zMm * (1 + explodeMm / (gapMm + lastMm));
  return {
    backMm,
    /** A pin reaches to the front of the last thing that it holds. */
    pinLengthMm: (pin: MechanismPart) => backMm(pin.zMm + pin.thicknessMm - lastMm) + lastMm - backMm(pin.zMm),
  };
};

/**
 * The parts of a mechanism in the 3D view. Every geometry is in millimetres, and one scale brings all of it into the scene:
 * width, holes, teeth and heights keep their proportions, whatever the kit is and however large the picture.
 */
export const renderFoundryParts = ({ pool, geometryCache, materialCache, parts, places, simulationScale, explodeMm, opacity, colorOf, isLater, liftOf, mechanismId = "" }: {
  pool: FoundryThreeObjectPool;
  geometryCache: Map<string, THREE.BufferGeometry>;
  materialCache: Map<string, THREE.Material>;
  parts: readonly MechanismPart[];
  places: readonly PartPlace[];
  simulationScale: number;
  /** How far the layers are pulled apart; 0 is as it is built. */
  explodeMm: number;
  opacity: number;
  colorOf: (part: MechanismPart) => string;
  /** Nobody has put it in place yet: only a trace of it shows where it will be. */
  isLater?: (part: MechanismPart) => boolean;
  /** How many millimetres a part is still in front of its place. */
  liftOf?: (part: MechanismPart) => number;
  /** Of a mechanism that is drawn beside the one that is open. */
  mechanismId?: string;
}) => {
  const geometry = (key: string, create: () => THREE.BufferGeometry) => cachedThreeResource(geometryCache, key, create, FOUNDRY_CACHE_MARKER);
  const material = <T extends THREE.Material>(key: string, create: () => T) => cachedThreeResource(materialCache, key, create, FOUNDRY_CACHE_MARKER);
  // Card is matt, so its light is diffuse only: the physically based material looks the same here and
  // costs a weak GPU several times as much per pixel and per compiled program.
  const matt = (color: string, shown = opacity) => material(`matt:${color}:${shown.toFixed(3)}`, () => new THREE.MeshLambertMaterial({
    color, transparent: shown < 0.995, opacity: shown,
    // A trace hides nothing that lies behind it.
    depthWrite: shown > TRACE_OPACITY,
    // The edges lie on the front: without this the two fight for one depth.
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  }));
  // Without blending it has the shader program of the other lines, which is ready before the view opens (warmRenderer.ts).
  const edges = (color: string) => material(`edges:${color}`, () => new THREE.LineBasicMaterial({ color, blending: THREE.NoBlending }));
  const units = threeUnitsPerMm(simulationScale);
  const { backMm, pinLengthMm } = stackOf(parts, explodeMm);

  parts.forEach((part, index) => {
    const { x, y, angle, stretch } = places[index];
    const lengthMm = part.kind === "pin" ? pinLengthMm(part) : 0;
    const key = part.kind === "pin" ? `${part.shape} ${lengthMm.toFixed(2)}` : part.shape;
    const { object } = pool.acquire(mechanismId + part.id, key, () => {
      if (part.kind === "pin") return new THREE.Mesh(geometry(key, () => pinGeometry(part, lengthMm)));
      const mesh = new THREE.Mesh(geometry(key, () => partGeometry(part)));
      return mesh.add(new THREE.LineSegments(
        geometry(`edges ${key}`, () => edgeGeometry(part)),
        edges(EDGE_COLOR),
      ));
    });
    const isTrace = isLater?.(part) ?? false;
    object.name = mechanismId + part.id;
    object.material = isTrace ? matt(TRACE_COLOR, TRACE_OPACITY) : matt(colorOf(part));
    const [outline] = object.children as THREE.LineSegments[];
    if (outline) outline.material = edges(isTrace ? TRACE_COLOR : EDGE_COLOR);
    object.position.copy(pointToThree({ x, y }, (backMm(part.zMm) + (liftOf?.(part) ?? 0)) * units));
    object.rotation.z = angle;
    object.scale.set(units * stretch, units, units);
  });
};

/** How high things reach in the scene: the front of all pins, that of the pin at one joint, and that of a piece of card so far from the board. */
export const foundryStackHeights = (parts: readonly MechanismPart[], simulationScale: number, explodeMm: number) => {
  const units = threeUnitsPerMm(simulationScale);
  const { backMm, pinLengthMm } = stackOf(parts, explodeMm);
  const highest = (among: readonly MechanismPart[]) => Math.max(0, ...among.map((part) =>
    backMm(part.zMm) + (part.kind === "pin" ? pinLengthMm(part) + HEAD_MM : part.thicknessMm))) * units;
  const pins = parts.filter(({ kind }) => kind === "pin");
  return {
    pins: highest(pins),
    at: (joint: string | undefined) => highest(pins.filter(({ on }) => on[0] === joint)) || highest(parts),
    card: (zMm: number) => (backMm(zMm) + CARD_MM) * units,
  };
};

/** A line that a joint draws, at one height. */
export const renderFoundryPath = (pool: FoundryThreeObjectPool, points: Point[], z: number, material: THREE.Material) => {
  if (points.length < 2) return;
  const { object: line, created } = pool.acquire("path", `${points.length}:${material.uuid}`, () => new THREE.Line(new THREE.BufferGeometry(), material));
  line.material = material;
  if (!created && line.userData.points === points && line.userData.z === z) return;
  // A geometry of its own each time: three gives new line distances a new buffer and frees the old one only with
  // the geometry that has it.
  line.geometry.dispose();
  line.geometry = new THREE.BufferGeometry().setFromPoints(points.map((point) => pointToThree(point, z)));
  line.computeLineDistances();
  Object.assign(line.userData, { points, z });
};
