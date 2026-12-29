import type { KitBuildV1, KitCharacterPinV1, KitGearUseV1, KitJointV1, KitStepV1 } from './kitBuild';
import { kitUnhandled, type KitMechanismType } from './kitDefinition';

/**
 * Assembly steps for a kit build, written from the kit build itself so part
 * names, pins and ground-beam hole numbers always agree with the parts list
 * and the layout sheet. Short, result-first English.
 */

type StepDraft = Omit<KitStepV1, 'id' | 'order'>;
export type KitStepTarget = { portId: string; name: string };

const listWords = (items: readonly (string | number)[]) =>
    items.length <= 1 ? `${items[0] ?? ''}` : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

const holesPhrase = (prefix: string, holes: readonly (string | number)[]) =>
    `${prefix} ${holes.length === 1 ? 'hole' : 'holes'} ${listWords(holes)}`;

const place = (item: Pick<KitJointV1, 'groundHole' | 'boardHole'>) =>
    item.groundHole !== undefined ? `ground-beam hole ${item.groundHole}`
        : item.boardHole ? `board hole ${item.boardHole}`
            : 'its mark on the layout sheet';

const holesOf = (...items: Array<{ groundHole?: number } | undefined>) =>
    items.flatMap(item => item?.groundHole !== undefined ? [item.groundHole] : []);

/** "an 8-tooth", "an 11-hole", "a 3-hole": numbers whose spoken form starts with a vowel take "an". */
export const kitCountArticle = (count: number) => {
    const spoken = Math.round(count);
    return spoken === 8 || spoken === 11 || spoken === 18 || (spoken >= 80 && spoken <= 89) ? 'an' : 'a';
};

const counted = (count: number, noun: string) => `${kitCountArticle(count)} ${count}-${noun}`;

const gearStep = (build: KitBuildV1, gear: KitGearUseV1): StepDraft => ({
    label: `Add ${gear.label.toLowerCase()}`,
    instruction: gear.printed
        ? `Put the printed ${gear.designTeeth}-tooth gear on an axle through ${place(gear)}.`
        : `Put ${counted(gear.teeth, 'tooth gear')} on an axle through ${place(gear)}.`,
    // A keeper on each side of the gear, as the parts list counts them.
    partNames: [gear.name, gear.axle, gear.axleKeeper, gear.axleKeeper].filter((name): name is string => Boolean(name)),
    groundHoles: holesOf(gear)
});

/** "the input joint pin", "the drive crank pin": a joint's pin, without saying pin twice. */
const pinOf = (joint: KitJointV1) => {
    const name = joint.label.toLowerCase();
    return name.endsWith(' pin') ? name : `${name} pin`;
};

const attachSteps = (joint: KitJointV1 | undefined, targets: readonly KitStepTarget[], lastJointId: string): StepDraft[] => {
    if (!joint) return [];
    return targets.filter(target => target.portId === joint.id).map(({ name: target }) => ({
        label: `Attach ${target}`,
        instruction: joint.id === lastJointId ? `Put ${target} on that pin too.` : `Put ${target} on the ${pinOf(joint)}.`,
        partNames: [target],
        groundHoles: []
    }));
};

/** A beam's hole for its first pin and for its second. As on the screen, spare holes stay behind the first pin. */
const pinHoles = ({ holes, spareHoles }: KitBuildV1['strips'][number]) => ({ first: spareHoles + 1, last: holes });

const fourBarSteps = (build: KitBuildV1, targets: readonly KitStepTarget[]): StepDraft[] => {
    const strip = (id: string) => build.strips.find(item => item.id === id)!;
    const joint = (id: string) => build.joints.find(item => item.id === id)!;
    const [input, coupler, output] = [strip('input'), strip('coupler'), strip('output')];
    const [a, b, c, d] = [joint('A'), joint('B'), joint('C'), joint('D')];
    return [
        { label: 'Add input link', instruction: `Pin hole ${pinHoles(input).first} of ${counted(input.holes, 'hole beam')} to ${place(a)}.`, partNames: [input.name, a.pin], groundHoles: holesOf(a) },
        { label: 'Add coupler', instruction: `Pin hole ${pinHoles(coupler).first} of ${counted(coupler.holes, 'hole beam')} to hole ${pinHoles(input).last} of the input beam.`, partNames: [coupler.name, b.pin], groundHoles: [] },
        { label: 'Add output link', instruction: `Pin hole ${pinHoles(output).first} of ${counted(output.holes, 'hole beam')} to ${place(d)}.`, partNames: [output.name, d.pin], groundHoles: holesOf(d) },
        { label: 'Join output to coupler', instruction: `Pin hole ${pinHoles(output).last} of the output beam to hole ${pinHoles(coupler).last} of the coupler beam.`, partNames: [c.pin], groundHoles: [] },
        ...attachSteps(c, targets, 'C'),
        ...targets.filter(target => target.portId === 'E').map(({ name }) => {
            const { holesAway = 1, pin } = joint('E');
            return { label: `Attach ${name}`, instruction: `Pin ${name} to hole ${pinHoles(coupler).first + Math.round(holesAway)} of the coupler beam.`, partNames: [pin, name], groundHoles: [] };
        }),
        ...attachSteps(b, targets, 'C')
    ];
};

const gearTrainSteps = (build: KitBuildV1, targets: readonly KitStepTarget[]): StepDraft[] => {
    const crank = build.crankPart;
    return [
        ...build.gears.map(gear => gearStep(build, gear)),
        {
            label: 'Check gears',
            instruction: build.gears.length === 2 ? 'Turn the drive gear. The output gear should turn the other way.' : 'Turn the drive gear. Every gear should turn.',
            partNames: [],
            groundHoles: []
        },
        ...targets.map(({ portId, name: target }) => {
            const gear = portId === 'B' ? 'drive' : 'output';
            const pin = build.joints.find(joint => joint.id === portId);
            const holes = pin?.holesAway;
            const instruction = pin && crank
                ? `Fix a crank beam on the ${gear} axle. Pin ${target} to it${holes ? `, ${fromAxle(holes)} from the axle` : ''}.`
                : `${pin ? 'Pin' : 'Attach'} ${target} to the ${gear} gear${holes ? `, ${Math.round(holes * build.pitchMm)} mm from its center` : ''}.`;
            return { label: `Attach ${target}`, instruction, partNames: [...(pin && crank ? [crank] : []), ...(pin ? [pin.pin] : []), target], groundHoles: [] };
        })
    ];
};

/** "1 hole", "2 holes": how far from a gear's axle a pin sits on a crank beam. */
const fromAxle = (holes: number) => `${Math.round(holes)} ${Math.round(holes) === 1 ? 'hole' : 'holes'}`;

const gearCrankSteps = (build: KitBuildV1, targets: readonly KitStepTarget[]): StepDraft[] => {
    const link = build.strips[0];
    const joint = (id: string) => build.joints.find(item => item.id === id)!;
    const crank = build.crankPart;
    const radius = fromAxle(joint('B').holesAway ?? 1);
    // A crank beam on each crank pin and both links, counted as the parts list counts them.
    const cranks = crank ? build.joints.filter(item => item.parts[0] === crank).map(() => crank) : [];
    return [
        ...build.gears.map(gear => gearStep(build, gear)),
        crank
            ? { label: 'Add cranks', instruction: `Fix a crank beam on each gear axle. Use its hole ${radius} from the axle.`, partNames: cranks, groundHoles: [] }
            : { label: 'Add cranks', instruction: `Use the gear hole ${radius} from each gear center as a crank pin.`, partNames: [], groundHoles: [] },
        { label: 'Add links', instruction: `Pin hole 1 of ${counted(link.holes, 'hole beam')} to each crank pin.`, partNames: [...build.strips.map(strip => strip.name), joint('B').pin, joint('C').pin], groundHoles: [] },
        { label: 'Join links', instruction: `Pin hole ${link.usedHoles} of both beams together.`, partNames: [joint('R').pin], groundHoles: [] },
        ...attachSteps(joint('R'), targets, 'R'),
        ...attachSteps(joint('B'), targets, 'R'),
        ...attachSteps(joint('C'), targets, 'R')
    ];
};

/** The character's own joints take the kit's pins, which are on the parts list: one step joins them. */
const joinCharacterSteps = (jointPins: readonly string[]): StepDraft[] => jointPins.length ? [{
    label: 'Join the character',
    instruction: jointPins.length === 1
        ? "Pin the character's parts together at its joint. It should turn freely."
        : `Pin the character's parts together at its ${jointPins.length} joints. Each should turn freely.`,
    // One name per pin, so the step reads "13 × Pin…".
    partNames: [...jointPins],
    groundHoles: []
}] : [];

/** One step per fixed part, named for it, with the kit pin for each of its holes. */
const characterSteps = (pins: readonly KitCharacterPinV1[], fixPin: string | undefined): StepDraft[] => {
    const byPart = new Map<string, KitCharacterPinV1[]>();
    pins.forEach(pin => byPart.set(pin.partName, [...(byPart.get(pin.partName) ?? []), pin]));
    return [...byPart.entries()].map(([part, partPins]) => {
        const beamHoles = partPins.map(pin => pin.groundHole).filter((hole): hole is number => hole !== undefined).sort((a, b) => a - b);
        const boardHoles = partPins.map(pin => pin.boardHole).filter((hole): hole is string => Boolean(hole));
        const instruction = beamHoles.length === partPins.length
            ? `Pin ${part} to ${holesPhrase('ground-beam', beamHoles)}.`
            : boardHoles.length === partPins.length
                ? `Pin ${part} to ${holesPhrase('board', boardHoles)}.`
                : `Fix ${part} in place at its marks on the layout sheet.`;
        const pinned = partPins.filter(pin => pin.groundHole !== undefined || pin.boardHole !== undefined);
        return { label: `Fix ${part}`, instruction, partNames: [part, ...(fixPin ? pinned.map(() => fixPin) : [])], groundHoles: beamHoles };
    });
};

/** The steps that build the mechanism, and the part a student turns to test it. */
const mechanismSteps = (build: KitBuildV1, type: KitMechanismType, targets: readonly KitStepTarget[]) => {
    switch (type) {
    case '4bar': return { steps: fourBarSteps(build, targets), drive: 'the input beam' };
    case 'gear': return { steps: gearTrainSteps(build, targets), drive: 'the drive gear' };
    case 'gear_linkage': return { steps: gearCrankSteps(build, targets), drive: 'the drive gear' };
    default: return kitUnhandled(type, 'kit mechanism type');
    }
};

/**
 * What the steps need besides the build: whether a path is drawn, the kit pin
 * for each joint between character parts and for each fixed character pin (as the parts list counts
 * them), and the ground beam's stand from the kit (its parts can share a name with a strip, which the
 * parts list then counts on one line).
 */
export type KitStepOptions = {
    hasPath: boolean;
    characterJointPins?: readonly string[];
    characterFixPin?: string;
    stand?: ReadonlyArray<{ name: string; quantity: number }>;
};

export const kitBuildSteps = (
    build: KitBuildV1,
    type: KitMechanismType,
    targets: readonly KitStepTarget[],
    { hasPath, characterJointPins = [], characterFixPin, stand = [] }: KitStepOptions
): KitStepV1[] => {
    const ground = build.ground;
    const mechanism = mechanismSteps(build, type, targets);
    const standParts = stand.flatMap(item => Array.from({ length: item.quantity }, () => item.name));
    const drafts: StepDraft[] = [
        {
            label: 'Gather parts',
            instruction: 'Get every part on the parts list.',
            partNames: [...build.parts.map(part => part.name), ...build.printed.map(part => part.name)],
            groundHoles: []
        },
        ...(ground?.kind === 'beam' ? [{
            label: 'Set up ground beam',
            instruction: standParts.length
                ? `Fix ${counted(ground.holes, 'hole beam')} to its stand. Line it up with the outline on the layout sheet.`
                : `Lay ${counted(ground.holes, 'hole beam')} on its outline on the layout sheet.`,
            partNames: [ground.name, ...standParts],
            groundHoles: ground.usedHoles
        }] : []),
        // The character is joined first, so the mechanism steps attach and fix it whole.
        ...joinCharacterSteps(characterJointPins),
        ...mechanism.steps,
        ...characterSteps(build.characterPins, characterFixPin),
        {
            label: 'Test motion',
            instruction: `Turn ${mechanism.drive} slowly.${hasPath && targets[0] ? ` ${targets[0].name} should follow the path line on the layout sheet.` : ''}`,
            partNames: [],
            groundHoles: []
        }
    ];
    return drafts.map((draft, index) => ({ id: `kit-step-${index + 1}`, order: index + 1, ...draft }));
};
