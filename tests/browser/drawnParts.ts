// The parts of a mechanism in the 3D view, against the one list of them (utils/mechanismParts.ts). How each part looks, with
// every kit, is measured in tests/part-sizes.test.ts. The browser tests ask what only a browser shows: that a step has the
// right parts, and what an edit, a drag, a slider or the time does to them.
import { expect, type Locator, type Page } from '@playwright/test';
import type { MechanismConfig, PhysicalKitSettings } from '../../types';
import { mechanismParts } from '../../utils/mechanismParts';
import { readBrowserAutosaveProject } from './autosaveIndexedDbProbe';

/** Its position is in the units of the scene with y up, its angle in radians to the left, its sizes in millimetres of the design. */
export type DrawnPart = { id: string; position: number[]; angle: number; zMm: number; sizeMm: number[]; color: string };

/**
 * An e2e build writes this list with each picture, so a change is in it a moment later. A slow computer draws a new shape in
 * steps, and the list is whole after the last one. A mechanism with errors is not drawn, and the list of the one before stays.
 */
export const drawnParts = async (rig: Locator): Promise<DrawnPart[]> => {
  await expect(rig, 'the whole mechanism is drawn').toHaveAttribute('data-three-topology-ready', 'true');
  return await rig.getAttribute('data-three-preview-renderable') === 'ready' ? JSON.parse(await rig.getAttribute('data-three-parts') ?? '[]') : [];
};

export const drawnPart = async (rig: Locator, id: string) => {
  const part = (await drawnParts(rig)).find(drawn => drawn.id === id);
  if (!part) throw new Error(`The 3D view has no part ${id}`);
  return part;
};

/** The parts that are not where they were, not turned as they were, or of another size. */
export const changedParts = async (rig: Locator, before: readonly DrawnPart[]) => {
  const numbers = ({ position, angle, sizeMm }: DrawnPart) => [...position, angle, ...sizeMm];
  const old = new Map(before.map(part => [part.id, numbers(part)]));
  const now = await drawnParts(rig);
  expect(now.map(({ id }) => id).sort(), 'no part comes or goes').toEqual([...old.keys()].sort());
  return now.filter(part => numbers(part).some((value, index) => Math.abs(value - old.get(part.id)![index]) > 0.01)).map(({ id }) => id);
};

/** What holds the character in front of a mechanism is drawn with the character. It is no part of the mechanism. */
export const holdsCharacter = ({ id }: Pick<DrawnPart, 'id'>) => /^(pin|spacer)-T\d/.test(id);

const drawnSizes = async (rig: Locator) => Object.fromEntries((await drawnParts(rig)).filter(part => !holdsCharacter(part)).map(({ id, sizeMm }) => [id, sizeMm]));

const listedSizes = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings) => {
  const extent = (values: number[]) => expect.closeTo(Math.max(...values) - Math.min(...values), 2);
  return Object.fromEntries(mechanismParts(mechanism, physicalKit).map(({ id, kind, outlineMm, thicknessMm }) => [id, [
    extent(outlineMm.map(({ x }) => x)),
    extent(outlineMm.map(({ y }) => y)),
    // The heads of a pin stand out, and only the 3D view knows how far.
    kind === 'pin' ? expect.any(Number) : expect.closeTo(thicknessMm, 2),
  ]]));
};

/** The 3D view has every part of this mechanism, as long, wide and thick as in the list, and no other part. */
export const expectPartsOf = (rig: Locator, mechanism: MechanismConfig, physicalKit: PhysicalKitSettings, message: string) =>
  expect.poll(() => drawnSizes(rig), { message }).toEqual(listedSizes(mechanism, physicalKit));

/** The same for the mechanism that the project has now. It is written down a moment after an edit, so the check waits for `edit`. */
export const expectPartsOfProject = (page: Page, rig: Locator, message: string, edit: Partial<MechanismConfig> = {}) => expect(async () => {
  const project = await readBrowserAutosaveProject(page);
  expect(project?.mechanisms[0], message).toMatchObject(edit);
  expect(await drawnSizes(rig), message).toEqual(listedSizes(project!.mechanisms[0], project!.settings.physicalKit));
}).toPass({ timeout: 10_000 });
