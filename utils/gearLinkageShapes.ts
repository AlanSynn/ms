import type { MechanismConfig } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import { FABRICATION_DEFAULT_GRID_PITCH_MM, FABRICATION_LINKAGE_LENGTH_CELLS, fabricationGearRadiusForTeeth } from './fabricationContract';
import { driveLinkDistance } from './fabricationReadiness';
import { crankAngles, linksPush } from './fourBarShapes';
import { gearTrainMeshPhaseRadAt, gearTrainOutputRatio, getCircleIntersection } from './kinematics';
import { evenlyAlong } from './pathAlignment';
import { inFourDirections, type MechanismLine } from './pathSearch';

/**
 * Small gear linkages that can be built and turned by hand, and the line that the joint of their two links draws. All lengths are
 * spaces between holes, and the axle of the drive gear is at 0,0. The fitter lays these lines on a path (`gearLinkagePathFit.ts`).
 */

/** The teeth of the gears from the drive gear to the output gear, and the length of both links. */
export type GearLinkage = { teeth: readonly number[]; driveLink: number; outputLink: number };

export type GearLinkageLine = MechanismLine & {
  linkage: GearLinkage;
  assemblyMode: NonNullable<MechanismConfig['assemblyMode']>;
  traceId: 'R';
  /** How far the output gear is turned in the teeth of the others. */
  phase: number;
};

/**
 * One train for each distance of 4 to 7 holes between the end gears, which turn the same way in every other one and against each
 * other in the rest. The end gears are the smallest ones that hold a pin.
 */
const TRAINS = [[24, 8, 24], [24, 8, 8, 24], [24, 24, 24], [24, 8, 24, 24]] as const;
/** A gear with 24 teeth has one hole in each quarter, one space from its axle. */
const PIN = 1;
/** It reaches one and a half spaces from its axle, and the board half a space past its last hole. */
const RIM = 1;

/**
 * Two linkages draw each line, one with the ends of the other one swapped. This has the one whose shorter link is at the drive gear:
 * there the pin of the output gear stays farther from the drive link.
 */
export const gearLinkages: readonly GearLinkage[] = TRAINS.flatMap((teeth) => FABRICATION_LINKAGE_LENGTH_CELLS.flatMap((driveLink) =>
  FABRICATION_LINKAGE_LENGTH_CELLS.filter((outputLink) => outputLink >= driveLink).map((outputLink) => ({ teeth, driveLink, outputLink }))));

/** What else lies in the layer of the drive link (`driveLinkLayer`), with the distance that it needs in spaces. */
export type DriveLinkLayer = { past: number; crank?: number; least: number };

/** The lines of all linkages whose links push each other all the way round and whose drive link hits nothing. */
export const gearLinkageLines = (layerOf: (linkage: GearLinkage) => DriveLinkLayer, pointCount: number): GearLinkageLine[] =>
  gearLinkages.flatMap((linkage) => {
    const { teeth, driveLink, outputLink } = linkage;
    const radii = teeth.map((count) => fabricationGearRadiusForTeeth(count) * SCENE_PX_PER_MM);
    const ground = radii.slice(1).reduce((sum, radius, index) => sum + radii[index] + radius, 0) / SCENE_PX_PER_MM / FABRICATION_DEFAULT_GRID_PITCH_MM;
    const axle = { x: ground, y: 0 };
    const ratio = gearTrainOutputRatio(radii);
    const meshed = gearTrainMeshPhaseRadAt(radii, radii.length - 1);
    const { past, crank, least } = layerOf(linkage);
    const outputTeeth = teeth.at(-1)!;
    const turnedBy = (tooth: number) => (tooth * 2 * Math.PI) / outputTeeth;
    return Array.from({ length: outputTeeth }, (_, tooth) => tooth).flatMap((tooth) => {
      const pins = crankAngles.map((angle) => {
        const outputAngle = angle * ratio + meshed + turnedBy(tooth);
        return {
          drive: { x: PIN * Math.cos(angle), y: PIN * Math.sin(angle) },
          output: { x: ground + PIN * Math.cos(outputAngle), y: PIN * Math.sin(outputAngle) },
        };
      });
      if (!pins.every(({ drive, output }) => linksPush(driveLink, outputLink, Math.hypot(output.x - drive.x, output.y - drive.y)))) return [];
      // With two equal links the crossed linkage is the open one with its ends swapped.
      return (driveLink === outputLink ? ['open'] as const : ['open', 'crossed'] as const).flatMap((assemblyMode) => {
        const joints = pins.map(({ drive, output }) => getCircleIntersection(drive, driveLink, output, outputLink, assemblyMode === 'open')!);
        const isFree = pins.every(({ drive, output }, index) => driveLinkDistance({ pin: drive, joint: joints[index], past }, axle, output, crank) >= least);
        if (!isFree) return [];
        // Angles are measured from the right. When a linkage lies another way, gears that turn against each other move apart twice as far.
        return inFourDirections({ linkage, assemblyMode, traceId: 'R' as const, rim: RIM, points: evenlyAlong(joints, pointCount) }, ground)
          .map((line) => ({ ...line, phase: turnedBy((tooth + ((1 - ratio) * line.groundAngle * outputTeeth) / 360) % outputTeeth) }));
      });
    });
  });
