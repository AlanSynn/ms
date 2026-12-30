import type { KitBuildV1, KitCharacterPinV1, KitJointV1, KitStepV1 } from './kitBuild';
import { oneAfterAnother } from './characterOnMechanism';
import { isOpenJoint, type CharacterPin } from './characterPinPlan';
import { kitUnhandled, type KitMechanismType } from './kitDefinition';
import type { MechanismPart } from './mechanismParts';

/**
 * Assembly steps for a kit build, written from the kit build itself so part
 * names, pins and ground-beam hole numbers always agree with the parts list
 * and the layout sheet. Short, result-first English.
 */

type StepDraft = Omit<KitStepV1, 'id' | 'order'>;
/** What an output moves, and the pieces that go onto its pin, from the back to the front. */
export type KitStepTarget = { portId: string; name: string; pieces: readonly string[] };

/** What a step adds: parts of the mechanism by their ids, with their names from the parts list, and what else it takes. */
type Adds = (ids: readonly string[], ...others: string[]) => Pick<StepDraft, 'partIds' | 'partNames'>;
const addsFrom = (parts: readonly MechanismPart[]): Adds => (ids, ...others) => ({
    ...(ids.length ? { partIds: ids } : {}),
    partNames: [...ids.flatMap(id => { const { name, extras = [] } = parts.find(part => part.id === id)!; return [name, ...extras]; }), ...others]
});

export const listWords = (items: readonly (string | number)[]) =>
    items.length <= 1 ? `${items[0] ?? ''}` : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/** What the step that joins the character says about the joints that the mechanism joins. */
export const leaveApart = (pins: readonly CharacterPin[]) => pins.filter(isOpenJoint).map(({ partNames }) => `Leave ${listWords(partNames)} apart.`);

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

/** Where the parts go that keep a gear on its axle. A kit without such parts says nothing. */
const keepInPlace = ({ extras = [], behind = 0, holds = [] }: MechanismPart, ground: string) => {
    if (!extras.length) return '';
    if (extras.length > behind) return ` Keep it in place behind the ${ground} and in front of the gear.`;
    return ` Keep it in place behind the ${ground}. ${holds.length > 1 ? 'The crank goes in front.' : 'A crank turns in front of it.'}`;
};

/** Each gear on its axle, with what keeps it there. */
const gearSteps = (build: KitBuildV1, adds: Adds, parts: readonly MechanismPart[]): StepDraft[] => build.gears.map((gear, index) => ({
    label: `Add ${gear.label.toLowerCase()}`,
    instruction: `Put ${gear.printed ? `the printed ${gear.teeth}-tooth gear` : counted(gear.teeth, 'tooth gear')} on an axle through ${place(gear)}.${
        keepInPlace(parts.find(({ id }) => id === `pin-${gear.id}`)!, build.ground?.kind === 'board' ? 'board' : 'beam')}`,
    ...adds([`gear-${index + 1}`, `pin-${gear.id}`]),
    groundHoles: holesOf(gear)
}));

/** What the mechanism moves goes on a pin that is there already. */
const attachSteps = (targets: readonly KitStepTarget[], portId: string, pin: string): StepDraft[] => targets
    .filter(target => target.portId === portId)
    .map(({ name, pieces }) => ({ label: `Attach ${name}`, instruction: `Put ${oneAfterAnother(pieces)} on ${pin}.`, partNames: [...pieces], groundHoles: [] }));

/** A beam's hole for its first pin and for its second. As on the screen, spare holes stay behind the first pin. */
const pinHoles = ({ holes, spareHoles }: KitBuildV1['strips'][number]) => ({ first: spareHoles + 1, last: holes });

const fourBarSteps = (build: KitBuildV1, targets: readonly KitStepTarget[], adds: Adds): StepDraft[] => {
    const strip = (id: string) => build.strips.find(item => item.id === id)!;
    const joint = (id: string) => build.joints.find(item => item.id === id)!;
    const [input, coupler, output] = [strip('input'), strip('coupler'), strip('output')];
    const [a, d] = [joint('A'), joint('D')];
    return [
        { label: 'Add input link', instruction: `Pin hole ${pinHoles(input).first} of ${counted(input.holes, 'hole beam')} to ${place(a)}.`, ...adds(['input', 'pin-A']), groundHoles: holesOf(a) },
        { label: 'Add coupler', instruction: `Pin hole ${pinHoles(coupler).first} of ${counted(coupler.holes, 'hole beam')} to hole ${pinHoles(input).last} of the input beam.`, ...adds(['coupler', 'pin-B']), groundHoles: [] },
        { label: 'Add output link', instruction: `Pin hole ${pinHoles(output).first} of ${counted(output.holes, 'hole beam')} to ${place(d)}.`, ...adds(['output', 'pin-D']), groundHoles: holesOf(d) },
        { label: 'Join output to coupler', instruction: `Pin hole ${pinHoles(output).last} of the output beam to hole ${pinHoles(coupler).last} of the coupler beam.`, ...adds(['pin-C']), groundHoles: [] },
        ...attachSteps(targets, 'C', 'that pin too'),
        ...targets.filter(target => target.portId === 'E').map(({ name, pieces }) => ({
            label: `Attach ${name}`, instruction: `Pin ${oneAfterAnother(pieces)} to hole ${pinHoles(coupler).first + Math.round(joint('E').holesAway!)} of the coupler beam.`, ...adds(['pin-E'], ...pieces), groundHoles: []
        })),
        ...attachSteps(targets, 'B', 'the input joint pin')
    ];
};

const has = (parts: readonly MechanismPart[], id: string) => parts.some(part => part.id === id);

const gearTrainSteps = (build: KitBuildV1, targets: readonly KitStepTarget[], adds: Adds, parts: readonly MechanismPart[]): StepDraft[] => [
    ...gearSteps(build, adds, parts),
    {
        label: 'Check gears',
        instruction: build.gears.length === 2 ? 'Turn the drive gear. The output gear should turn the other way.' : 'Turn the drive gear. Every gear should turn.',
        partNames: [],
        groundHoles: []
    },
    ...targets.map(({ portId, name, pieces }) => {
        const [gear, crank] = portId === 'B' ? ['drive', 'crank-1'] : ['output', `crank-${build.gears.length}`];
        // A gear without holes holds no pin.
        const holes = build.joints.find(joint => joint.id === portId)?.holesAway;
        return {
            label: `Attach ${name}`,
            instruction: !holes ? `Attach ${name} to the ${gear} gear.`
                : has(parts, crank) ? `Fix a crank beam on the ${gear} axle. Pin ${oneAfterAnother(pieces)} to it, ${fromAxle(holes)} from the axle.`
                    : `Pin ${oneAfterAnother(pieces)} to the ${gear} gear, ${Math.round(holes * build.pitchMm)} mm from its center.`,
            ...adds(holes ? [...(has(parts, crank) ? [crank] : []), `pin-${portId}`] : [], ...pieces),
            groundHoles: []
        };
    })
];

/** "1 hole", "2 holes": how far from a gear's axle a pin sits on a crank beam. */
const fromAxle = (holes: number) => `${Math.round(holes)} ${Math.round(holes) === 1 ? 'hole' : 'holes'}`;

const gearCrankSteps = (build: KitBuildV1, targets: readonly KitStepTarget[], adds: Adds, parts: readonly MechanismPart[]): StepDraft[] => {
    const [link] = build.strips;
    const radius = fromAxle(build.joints.find(({ id }) => id === 'B')!.holesAway!);
    return [
        ...gearSteps(build, adds, parts),
        has(parts, 'crank-1')
            ? { label: 'Add cranks', instruction: `Fix a crank beam on each gear axle. Use its hole ${radius} from the axle.`, ...adds(['crank-1', `crank-${build.gears.length}`]), groundHoles: [] }
            : { label: 'Add cranks', instruction: `Use the gear hole ${radius} from each gear center as a crank pin.`, partNames: [], groundHoles: [] },
        { label: 'Add links', instruction: `Pin hole 1 of ${counted(link.holes, 'hole beam')} to each crank pin.`, ...adds(['link-1', 'link-2', 'pin-B', 'pin-C']), groundHoles: [] },
        { label: 'Join links', instruction: `Pin hole ${link.usedHoles} of both beams together.`, ...adds(['pin-R']), groundHoles: [] },
        ...attachSteps(targets, 'R', 'that pin too'),
        ...attachSteps(targets, 'B', 'the drive crank pin'),
        ...attachSteps(targets, 'C', 'the output crank pin')
    ];
};

/** The character's own joints take the kit's pins, which are on the parts list: one step joins them. */
const joinCharacterSteps = (jointPins: readonly string[], leftApart: readonly string[]): StepDraft[] => jointPins.length ? [{
    label: 'Join the character',
    instruction: [jointPins.length === 1
        ? "Pin the character's parts together at one joint. It should turn freely."
        : `Pin the character's parts together at ${jointPins.length} joints. Each should turn freely.`, ...leftApart].join(' '),
    // One name per pin, so the step reads "13 × Pin…".
    partNames: [...jointPins],
    groundHoles: []
}] : [];

/** A kit's word for a small part, without its number, and how many of them: "3 bushes" of "Bush (3713)". */
const countedKeepers = (name: string, count: number) => {
    const word = name.replace(/ \(.*\)$/, '').toLowerCase();
    return `${count} ${word}${count === 1 ? '' : /(?:s|x|ch|sh)$/.test(word) ? 'es' : 's'}`;
};

/** One step per still part, named for it, with what holds it in front of the mechanism in each of its holes (`standParts`). */
const characterSteps = (pins: readonly KitCharacterPinV1[], held: readonly MechanismPart[], canStand: boolean): StepDraft[] => {
    const pinned = pins.filter(pin => pin.groundHole !== undefined || pin.boardHole !== undefined);
    return [...new Set(pins.map(({ partName }) => partName))].map((part): StepDraft => {
        const own = pinned.filter(({ partName }) => partName === part);
        if (!own.length) return {
            label: `Fix ${part}`, partNames: [part], groundHoles: [],
            instruction: `Hold ${part} in front of the mechanism at its marks on the layout sheet.${canStand ? '' : ' The kit has no part for this.'}`
        };
        const beamHoles = own.flatMap(({ groundHole }) => groundHole ?? []).sort((a, b) => a - b);
        const holes = beamHoles.length ? holesPhrase('ground-beam', beamHoles) : holesPhrase('board', own.map(({ boardHole }) => boardHole!));
        const parts = held.filter(({ on }) => own.some(pin => on[0] === `T${pinned.indexOf(pin) + 1}`));
        const spacers = parts.filter(({ kind }) => kind === 'spacer');
        const instruction = !spacers.length ? `Pin ${part} to ${holes}, in front of the mechanism.`
            : `Put ${part} on ${own.length > 1 ? 'axles' : 'an axle'} through ${holes}, with ${countedKeepers(spacers[0].name, spacers.length / own.length)} behind it${own.length > 1 ? ' on each' : ''}. ${
                `Keep it in place behind the ${beamHoles.length ? 'beam' : 'board'} and in front of ${part}.`}`;
        return { label: `Fix ${part}`, instruction, partNames: [part, ...parts.flatMap(({ name, extras = [] }) => [name, ...extras])], groundHoles: beamHoles };
    });
};

/** The steps that build the mechanism, and the part a student turns to test it. */
const mechanismSteps = (build: KitBuildV1, type: KitMechanismType, targets: readonly KitStepTarget[], parts: readonly MechanismPart[]) => {
    const adds = addsFrom(parts);
    switch (type) {
    case '4bar': return { steps: fourBarSteps(build, targets, adds), drive: 'the input beam' };
    case 'gear': return { steps: gearTrainSteps(build, targets, adds, parts), drive: 'the drive gear' };
    case 'gear_linkage': return { steps: gearCrankSteps(build, targets, adds, parts), drive: 'the drive gear' };
    default: return kitUnhandled(type, 'kit mechanism type');
    }
};

/**
 * What the steps need besides the build: the mechanism's parts, whether a path is drawn, the kit pin
 * for each joint between character parts and what holds its still parts (as the parts list counts them),
 * and the ground beam's stand from the kit (its parts can share a name with a strip, which the parts list
 * then counts on one line).
 */
export type KitStepOptions = {
    parts: readonly MechanismPart[];
    hasPath: boolean;
    characterJointPins?: readonly string[];
    /** One line for each joint that stays open until the mechanism is built. */
    leftApart?: readonly string[];
    /** The parts that hold the character's still parts, T1 in the first hole that has a pin, and whether the kit has such parts. */
    held?: readonly MechanismPart[];
    canStand?: boolean;
    stand?: ReadonlyArray<{ name: string; quantity: number }>;
};

export const kitBuildSteps = (
    build: KitBuildV1,
    type: KitMechanismType,
    targets: readonly KitStepTarget[],
    { parts, hasPath, characterJointPins = [], leftApart = [], held = [], canStand = true, stand = [] }: KitStepOptions
): KitStepV1[] => {
    const ground = build.ground;
    const mechanism = mechanismSteps(build, type, targets, parts);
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
        // The character is joined first, up to the joints that are on the mechanism, so the steps after it attach and fix it.
        ...joinCharacterSteps(characterJointPins, leftApart),
        ...mechanism.steps,
        ...characterSteps(build.characterPins, held, canStand),
        {
            label: 'Test motion',
            instruction: `Turn ${mechanism.drive} slowly.${hasPath && targets[0] ? ` ${targets[0].name} should follow the path line on the layout sheet.` : ''}`,
            partNames: [],
            groundHoles: []
        }
    ];
    return drafts.map((draft, index) => ({ id: `kit-step-${index + 1}`, order: index + 1, ...draft }));
};
