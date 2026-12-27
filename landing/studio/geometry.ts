// Cartesian millimetres from the wheel axle. One drawing unit is 2/3 mm.
export type Pin = 20 | 40;
export type Frame = [number, number, number, number];
export type Cycles = Record<Pin, Frame[]>;

export function pawCenter([,, x, y]: Frame): [number, number] {
  const angle = Math.atan2(y - 160, x);
  const c = Math.cos(angle) / 1.5, s = Math.sin(angle) / 1.5;
  return [138*c - 145*s, 160 + 138*s + 145*c];
}
