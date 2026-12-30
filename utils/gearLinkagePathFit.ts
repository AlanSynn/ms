import type { MechanismConfig, PhysicalKitSettings, ProjectMotionPath, ProjectState } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import { fabricationGearRadiusForTeeth } from './fabricationContract';
import { driveLinkLayer } from './fabricationReadiness';
import { gearLinkageLines, type GearLinkageLine } from './gearLinkageShapes';
import { mechanismOutputBindings, mechanismWithOutputBindings } from './mechanismBindings';
import { normalizeMechanismToFabricationSet } from './mechanismReference';
import { closestMechanismOnPath, COARSE_LINE_SAMPLES, mechanismOnPath } from './pathSearch';

/** A mechanism as the gear linkage of a line, for a board with this hole spacing. */
export const asGearLinkage = (
  mechanism: MechanismConfig,
  { linkage: { teeth, driveLink, outputLink }, phase, assemblyMode }: Pick<GearLinkageLine, 'linkage' | 'phase' | 'assemblyMode'>,
  gridPitchMm: number,
): MechanismConfig => {
  const pitch = gridPitchMm * SCENE_PX_PER_MM;
  const gearTrainRadii = teeth.map((count) => fabricationGearRadiusForTeeth(count, gridPitchMm) * SCENE_PX_PER_MM);
  return normalizeMechanismToFabricationSet({
    ...mechanism,
    type: 'gear_linkage',
    gearTrainRadii,
    crankLength: gearTrainRadii[0],
    rockerLength: gearTrainRadii.at(-1)!,
    couplerPointDist: pitch,
    couplerPointAngle: 0,
    couplerLength: driveLink * pitch,
    outputLinkLength: outputLink * pitch,
    phase,
    assemblyMode,
    fabricationMetadata: { ...mechanism.fabricationMetadata, gridPitchMm },
  });
};

/** The lines of all linkages for one kind of parts. They do not depend on the path, so the last ones are kept. */
let lastLines: { key: string; lines: GearLinkageLine[] } | undefined;
const linesForKit = (kit: PhysicalKitSettings, mechanism: MechanismConfig) => {
  const key = JSON.stringify([kit.buildKit, kit.gridPitchMm, kit.stripWidthMm]);
  if (lastLines?.key !== key) {
    lastLines = { key, lines: gearLinkageLines((linkage) => {
      const { leastMm, ...layer } = driveLinkLayer(asGearLinkage(mechanism, { linkage, phase: 0, assemblyMode: 'open' }, kit.gridPitchMm), kit);
      return { ...layer, least: leastMm / kit.gridPitchMm };
    }, COARSE_LINE_SAMPLES) };
  }
  return lastLines.lines;
};

/** The place for the part is the pin that joins both links: the lists have the lines of no other. */
const withPartOnSharedPin = (mechanism: MechanismConfig): MechanismConfig => {
  const [first, ...others] = mechanism.outputs?.length ? mechanismOutputBindings(mechanism) : [];
  const made = { ...mechanism, fabricationMetadata: { ...mechanism.fabricationMetadata, pathFit: undefined } };
  return first ? mechanismWithOutputBindings(made, [{ ...first, portId: 'R', outputTraceId: 'R', fit: undefined }, ...others]) : made;
};

/** The gear linkage that runs closest to the path and can be built, or undefined when the kit has the parts for none. */
export const fitGearLinkageToPath = (project: ProjectState, mechanism: MechanismConfig, path: ProjectMotionPath) => {
  const { physicalKit } = project.settings;
  const onSharedPin = withPartOnSharedPin(mechanism);
  return closestMechanismOnPath(project, path, linesForKit(physicalKit, mechanism), {
    mechanismFor: (line, anchor) => asGearLinkage(mechanismOnPath(project, onSharedPin, path, line, anchor), line, physicalKit.gridPitchMm),
    partsOf: ({ linkage }) => JSON.stringify(linkage),
    orderOf: ({ linkage: { teeth, driveLink, outputLink }, phase, assemblyMode, groundAngle }, anchor) => [
      teeth.length, driveLink, outputLink, anchor.x, anchor.y, groundAngle, assemblyMode === 'crossed' ? 1 : 0, phase,
    ],
    finish: (built) => built,
  });
};
