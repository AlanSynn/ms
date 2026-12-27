// Build only. The two settings share the guide's branch and fixed pivots.
import { createLessonProject } from '../../utils/project';
import { calculateLinkage } from '../../utils/kinematics';
import { SCENE_PX_PER_MM } from '../../utils/coordinates';
import type { Cycles, Frame, Pin } from './geometry';
export * from './geometry';

const [arm] = createLessonProject('waving-arm').mechanisms;
const mm = (n: number) => +(n / SCENE_PX_PER_MM).toFixed(4);
export function sample(pin: Pin | 30): Frame[] {
  const mechanism = { ...arm, crankLength: pin * SCENE_PX_PER_MM };
  return Array.from({length:360}, (_, degree) => {
    const t = (degree * Math.PI / 180 - arm.driverPhaseOffset!) / arm.speed1!;
    const {p1,p2,j1,j2,isValid} = calculateLinkage(mechanism, t);
    if (!isValid || mm(p2.x - p1.x) !== 0 || mm(p2.y - p1.y) !== 160 ||
      mm(arm.couplerLength) !== 160 || mm(arm.rockerLength) !== 80 || j2.x <= p2.x) {
      throw new Error(`Check the waving tiger pattern at ${pin} mm, ${degree}°`);
    }
    return [mm(j1.x - p1.x), mm(j1.y - p1.y), mm(j2.x - p1.x), mm(j2.y - p1.y)];
  });
}
export const cycles: Cycles = {20:sample(20), 40:sample(40)};
