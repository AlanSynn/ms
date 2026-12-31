import { FIT_AGAIN } from '../utils/severalParts';

/** What stands in the way of a mechanism that no fit has laid on the limb yet, other than that it pulls the limb too far. */
export const besidesReach = (lines: string[]) => lines.filter(line => !line.includes(FIT_AGAIN));
