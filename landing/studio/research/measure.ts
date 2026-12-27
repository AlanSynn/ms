import { pawCenter, type Frame, type Pin } from '../geometry';

export const pins = [20, 40] as const;

export function measure(frames: Frame[]) {
  const heights = frames.map(frame => pawCenter(frame)[1]);
  const low = Math.min(...heights);
  const high = Math.max(...heights);
  return { heights, low, high, span: high - low };
}

export function csv(cycles: Record<Pin, Frame[]>) {
  const rows = ['radius_mm,angle_deg,crank_x_mm,crank_y_mm,output_x_mm,output_y_mm,paw_x_mm,paw_y_mm'];
  for (const pin of pins) {
    cycles[pin].forEach((frame, angle) => rows.push([pin, angle, ...frame, ...pawCenter(frame)].join(',')));
  }
  return rows.join('\r\n') + '\r\n';
}

export const plotY = (height: number) => (300 - height) * 180 / 160;
export const reading = (model: number, paper: boolean) => paper ? (model - 160) / 2 : model;
