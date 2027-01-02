import type { EndGearsStand } from '../types';
import { gearStand } from './kinematics';
import type { KitBuildV1, KitCharacterPinV1, KitJointV1, KitStepV1 } from './kitBuild';
import { oneAfterAnother } from './characterOnMechanism';
import { isOpenJoint, type CharacterPin } from './characterPinPlan';
import { kitUnhandled, type KitMechanismType } from './kitDefinition';
import type { MechanismPart, PartJoint } from './mechanismParts';
import { objectOnTwoPins } from './objectSteps';

/**
 * Assembly steps for a kit build, written from the kit build itself so part
 * names, pins and ground-beam hole numbers always agree with the parts list
 * and the layout sheet. Short, result-first English.
 */

/** A step that does not say what it does builds the mechanism. */
type StepDraft = Omit<KitStepV1, 'id' | 'order' | 'phase'> & Partial<Pick<KitStepV1, 'phase'>>;
/** The parts of a step with repeats counted, so a pin named twice reads "2 × Pin" once. */
export const countedParts = (names: readonly string[]) => {
    const counts = new Map<string, number>();
    names.forEach(name => counts.set(name, (counts.get(name) ?? 0) + 1));
    return [...counts].map(([name, count]) => ({ name, label: count > 1 ? `${count} × ${name}` : name }));
};

/** What an output moves, the joint or the hole that it is in, and the pieces that go onto its pin, from the back to the front, with their ids in the project. */
export type KitStepTarget = { joint: string; name: string; pieces: readonly string[]; pieceIds: readonly string[] };

/** What a step adds: parts of the mechanism by their ids, with their names from the parts list, and what else it takes. */
type Adds = (ids: readonly string[], ...others: string[]) => Pick<StepDraft, 'partIds' | 'partNames'>;
const addsFrom = (parts: readonly MechanismPart[]): Adds => (ids, ...others) => ({
    ...(ids.length ? { partIds: ids } : {}),
    partNames: [...ids.flatMap(id => { const { name, extras = [] } = parts.find(part => part.id === id)!; return [name, ...extras]; }), ...others]
});

/** Whether a still part has a hole that takes a pin there. Otherwise it has a mark, and somebody holds it. */
export const isPinned = ({ groundHole, crossHole, boardHole }: Pick<KitCharacterPinV1, 'groundHole' | 'crossHole' | 'boardHole'>) =>
    groundHole !== undefined || crossHole !== undefined || Boolean(boardHole);
/** Which of these pins, counted from 0, go into the cross beam, for `standParts`. */
export const inCrossBeam = (pins: readonly Pick<KitCharacterPinV1, 'crossHole'>[]) => pins.flatMap(({ crossHole }, index) => crossHole === undefined ? [] : [index]);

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

/** A kit's word for a small part, without its number, and how many of them: "3 bushes" of "Bush (3713)". */
const countedKeepers = (name: string, count: number) => {
    const word = name.replace(/ \(.*\)$/, '').toLowerCase();
    return `${count} ${word}${count === 1 ? '' : /(?:s|x|ch|sh)$/.test(word) ? 'es' : 's'}`;
};

/** What keeps something of a kit on its axle: some behind the ground, and the others in front. The words of a step and its side view both read it here. */
export const keepersOf = ({ extras = [], behind = 0 }: Pick<MechanismPart, 'extras' | 'behind'>) => [extras.slice(0, behind), extras.slice(behind)];

/** Where the keepers of an axle go. A kit without such parts says nothing. */
const keepInPlace = (axle: MechanismPart, ground: string, front: string, each = '') => {
    const [behind, inFront] = keepersOf(axle);
    if (!behind.length) return '';
    const back = ` Add ${countedKeepers(behind[0], behind.length)} behind the ${ground}`;
    return inFront.length ? `${back} and ${inFront.length} in front of ${front}${each}, so that it stays there.`
        : `${back}. ${axle.holds!.length > 1 ? 'The crank goes in front.' : `A crank turns in front of ${front}.`}`;
};

/** Each gear on its axle, with what keeps it there. */
const gearSteps = (build: KitBuildV1, adds: Adds, parts: readonly MechanismPart[]): StepDraft[] => build.gears.map((gear, index) => ({
    label: `Add ${gear.label.toLowerCase()}`,
    instruction: `Put ${gear.printed ? `the printed ${gear.teeth}-tooth gear` : counted(gear.teeth, 'tooth gear')} on an axle through ${place(gear)}.${
        keepInPlace(parts.find(({ id }) => id === `pin-${gear.id}`)!, build.ground?.kind === 'board' ? 'board' : 'beam', 'the gear')}`,
    ...adds([`gear-${index + 1}`, `pin-${gear.id}`]),
    groundHoles: holesOf(gear)
}));

/** What the mechanism moves goes on a pin that is there already, or an object on two pins. */
const attachSteps = (targets: readonly KitStepTarget[], joint: string, pin: string, adds: Adds, parts: readonly MechanismPart[]): StepDraft[] => targets
    .filter(target => target.joint === joint)
    .map(target => onTwoPins(target, adds, parts, beamName) ?? ({
        label: `Attach ${target.name}`, instruction: `Put ${oneAfterAnother(target.pieces)} on ${pin}.`, partNames: [...target.pieces], pieceIds: target.pieceIds, joints: [joint], groundHoles: []
    }));

const beamName = ({ label }: MechanismPart) => `${label.toLowerCase().replace(' link', '')} beam`;

const onTwoPins = ({ joint, name, pieces, pieceIds }: KitStepTarget, adds: Adds, parts: readonly MechanismPart[], holder: (part: MechanismPart) => string, scale = 1): StepDraft | undefined => {
    const second = parts.find(({ id }) => id === `pin-${joint}`)?.second;
    if (!second) return undefined;
    const { instruction, newPins } = objectOnTwoPins(parts, joint as PartJoint, oneAfterAnother(pieces), { verb: 'Pin', pin: 'pin', holder, scale });
    return { label: `Attach ${name}`, instruction: `${instruction}.`, ...adds(newPins.map(at => `pin-${at}`), ...pieces), pieceIds, joints: [joint, second.joint], groundHoles: [] };
};

/** A beam's hole for its first pin and for its second. As on the screen, spare holes stay behind the first pin. */
const pinHoles = ({ holes, spareHoles }: KitBuildV1['strips'][number]) => ({ first: spareHoles + 1, last: holes });

/** What the mechanism moves in the middle of a link comes with a pin of its own. */
const attachToLink = (
    build: KitBuildV1, targets: readonly KitStepTarget[], letter: string, link: { id: string; name: string }, adds: Adds, parts: readonly MechanismPart[]
): StepDraft[] => {
    const strip = build.strips.find(({ id }) => id === link.id)!;
    return targets.filter(({ joint }) => joint.startsWith(letter) && build.joints.some(({ id }) => id === joint)).map(target => onTwoPins(target, adds, parts, beamName) ?? ({
        label: `Attach ${target.name}`, pieceIds: target.pieceIds, joints: [target.joint],
        instruction: `Pin ${oneAfterAnother(target.pieces)} to hole ${pinHoles(strip).first + Math.round(build.joints.find(({ id }) => id === target.joint)!.holesAway!)} of the ${link.name} beam.`,
        ...adds([`pin-${target.joint}`], ...target.pieces), groundHoles: []
    }));
};

const fourBarSteps = (build: KitBuildV1, targets: readonly KitStepTarget[], adds: Adds, parts: readonly MechanismPart[]): StepDraft[] => {
    const strip = (id: string) => build.strips.find(item => item.id === id)!;
    const joint = (id: string) => build.joints.find(item => item.id === id)!;
    const [input, coupler, output] = [strip('input'), strip('coupler'), strip('output')];
    const [a, d] = [joint('A'), joint('D')];
    return [
        { label: 'Add input link', instruction: `Pin hole ${pinHoles(input).first} of ${counted(input.holes, 'hole beam')} to ${place(a)}.`, ...adds(['input', 'pin-A']), groundHoles: holesOf(a) },
        { label: 'Add coupler', instruction: `Pin hole ${pinHoles(coupler).first} of ${counted(coupler.holes, 'hole beam')} to hole ${pinHoles(input).last} of the input beam.`, ...adds(['coupler', 'pin-B']), groundHoles: [] },
        { label: 'Add output link', instruction: `Pin hole ${pinHoles(output).first} of ${counted(output.holes, 'hole beam')} to ${place(d)}.`, ...adds(['output', 'pin-D']), groundHoles: holesOf(d) },
        { label: 'Join output to coupler', instruction: `Pin hole ${pinHoles(output).last} of the output beam to hole ${pinHoles(coupler).last} of the coupler beam.`, ...adds(['pin-C']), groundHoles: [] },
        ...attachSteps(targets, 'C', 'that pin too', adds, parts),
        ...attachToLink(build, targets, 'E', { id: 'coupler', name: 'coupler' }, adds, parts),
        ...attachSteps(targets, 'B', 'the input joint pin', adds, parts)
    ];
};

const has = (parts: readonly MechanismPart[], id: string) => parts.some(part => part.id === id);

const gearTrainSteps = (build: KitBuildV1, targets: readonly KitStepTarget[], adds: Adds, parts: readonly MechanismPart[]): StepDraft[] => [
    ...gearSteps(build, adds, parts),
    {
        phase: 'turn',
        label: 'Check gears',
        instruction: build.gears.length === 2 ? 'Turn the drive gear. The output gear should turn the other way.' : 'Turn the drive gear. Every gear should turn.',
        partNames: [],
        groundHoles: []
    },
    ...targets.map((target, order): StepDraft => {
        const { joint, name, pieces, pieceIds } = target;
        const index = joint === 'B' ? 0 : joint === 'C' ? build.gears.length - 1 : Number(/^H(\d+)/.exec(joint)?.[1]) - 1;
        const gear = build.gears[index].label.toLowerCase();
        const crank = `crank-${index + 1}`;
        // A gear without holes holds no pin.
        const pin = build.joints.find(({ id }) => id === joint);
        const holes = pin?.holesAway;
        // Two parts on one train move together as on the screen only when their pins point like this at one moment.
        const stand = pin && targets.length > 1 ? standOf(build, build.gears[index], pin) : undefined;
        const points = stand?.words ?? '';
        const still = points && order ? ` ${PULL_FORWARD}` : '';
        const fixed = `Fix a crank beam on the ${gear.replace(' gear', '')} axle.${points ? ` Point it ${points}.${still}` : ''}`;
        const held = onTwoPins(target, adds, parts, () => gear, build.scale);
        const ends = stand?.turned ? { ends: { drive: 'pin' as const, output: { ...stand.turned, gear: index } } } : {};
        if (held && !has(parts, crank)) return { ...held, ...ends, instruction: `${held.instruction}${points ? ` Point its middle hole ${points}.` : ''}${still}` };
        if (held) return { ...held, ...ends, instruction: `${fixed} ${held.instruction}`, partIds: [crank, ...held.partIds!], partNames: [...adds([crank]).partNames, ...held.partNames] };
        return {
            label: `Attach ${name}`,
            pieceIds,
            joints: [joint],
            ...ends,
            instruction: !holes ? `Attach ${name} to the ${gear}.`
                : has(parts, crank) ? `${fixed} Pin ${oneAfterAnother(pieces)} to it, ${fromAxle(holes)} from the axle.`
                    : `Pin ${oneAfterAnother(pieces)} to the ${gear}, ${Math.round(holes * build.pitchMm)} mm from its center${points ? `, in the hole that points ${points}` : ''}.${still}`,
            ...adds(holes ? [...(has(parts, crank) ? [crank] : []), `pin-${joint}`] : [], ...pieces),
            groundHoles: []
        };
    })
];

/** "1 hole", "2 holes": how far from a gear's axle a pin sits on a crank beam. */
const fromAxle = (holes: number) => `${Math.round(holes)} ${Math.round(holes) === 1 ? 'hole' : 'holes'}`;

/** Where a crank points, counted from the right and to the left. */
const DIRECTIONS = ['to the right', 'up', 'to the left', 'down'];

/** "1 tooth", "2 teeth", and between two teeth "half a tooth" or "2 and a half teeth". */
const teethWords = (teeth: number) => teeth === 0.5 ? 'half a tooth'
    : `${Math.floor(teeth)}${teeth % 1 ? ' and a half' : ''} ${teeth === 1 ? 'tooth' : 'teeth'}`;

const PULL_FORWARD = 'To turn one gear alone, pull it forward, free of the others.';

/** Where the pin of a gear stands, in the moment that the layout is made for. */
const standOf = ({ gears }: KitBuildV1, gear: KitBuildV1['gears'][number], pin: KitJointV1) => {
    const [axle, at] = [gear, pin].map(({ xMm, yMm }) => ({ x: xMm, y: yMm }));
    const { quarter, teeth: past } = gearStand(axle, at, gear.teeth);
    // The screen draws the teeth of MotionCraft's own gears, which can be printed. The gears of a kit have a tooth or a gap in line
    // with each hole, so every second one ends half a tooth on.
    const teeth = gear.printed || gears.indexOf(gear) % 2 === 0 ? Math.round(past) : Math.floor(past) + 0.5;
    const text = teethWords(Math.abs(teeth));
    return {
        quarter, words: `${DIRECTIONS[quarter]}${teeth ? ` and ${text} ${DIRECTIONS[(quarter + (teeth > 0 ? 1 : 3)) % 4]}` : ''}`,
        turned: teeth ? { quarter, teeth, text } : undefined
    };
};

/** How the two cranks point to each other decides the motion. The layout sheet shows the same moment. */
const cranksPoint = (build: KitBuildV1, crank: string): { words: string; ends: EndGearsStand } => {
    const stand = (gear: KitBuildV1['gears'][number], pin: string) => standOf(build, gear, build.joints.find(({ id }) => id === pin)!);
    const [drive, output] = [stand(build.gears[0], 'B'), stand(build.gears.at(-1)!, 'C')];
    return {
        words: !output.turned && drive.quarter === output.quarter ? `Point both ${crank}s ${drive.words}.`
            : `Point the drive ${crank} ${drive.words}, and the output ${crank} ${output.words}.`,
        ends: { drive: 'pin', ...(output.turned ? { output: output.turned } : {}) }
    };
};

const gearCrankSteps = (build: KitBuildV1, targets: readonly KitStepTarget[], adds: Adds, parts: readonly MechanismPart[]): StepDraft[] => {
    const [drive, output] = ['link-1', 'link-2'].map(id => build.strips.find(strip => strip.id === id)!);
    const [driveLink, outputLink] = [drive, output].map(strip => ({ beam: counted(strip.holes, 'hole beam'), ...pinHoles(strip) }));
    const alike = drive.holes === output.holes && drive.spareHoles === output.spareHoles;
    const radius = fromAxle(build.joints.find(({ id }) => id === 'B')!.holesAway!);
    const onAxles = has(parts, 'crank-1');
    // Two gears with nothing between them do not turn each other.
    const point = build.gears.length > 2 ? cranksPoint(build, onAxles ? 'crank' : 'crank pin') : undefined;
    return [
        ...gearSteps(build, adds, parts),
        {
            label: 'Add cranks',
            instruction: `${onAxles ? `Fix a crank beam on each gear axle. The link goes ${radius} from the axle.` : `Use the gear hole ${radius} from each gear center as a crank pin.`}${
                point ? ` ${point.words} ${PULL_FORWARD}` : ''}`,
            ...adds(onAxles ? ['crank-1', `crank-${build.gears.length}`] : []),
            joints: ['B', 'C'], ends: point?.ends,
            groundHoles: []
        },
        {
            label: 'Add links',
            instruction: alike ? `Pin hole ${driveLink.first} of ${driveLink.beam} to each crank pin.`
                : `Pin hole ${driveLink.first} of ${driveLink.beam} to the drive crank pin, and hole ${outputLink.first} of ${outputLink.beam} to the output crank pin.`,
            ...adds(['link-1', 'link-2', 'pin-B', 'pin-C']),
            groundHoles: []
        },
        {
            label: 'Join links',
            instruction: alike ? `Pin hole ${driveLink.last} of both beams together.` : `Pin hole ${driveLink.last} of the drive beam to hole ${outputLink.last} of the output beam.`,
            ...adds(['pin-R']),
            groundHoles: []
        },
        ...attachSteps(targets, 'R', 'that pin too', adds, parts),
        ...attachToLink(build, targets.filter(({ joint }) => joint !== 'B'), 'B', { id: 'link-1', name: 'drive' }, adds, parts),
        ...attachToLink(build, targets.filter(({ joint }) => joint !== 'C'), 'C', { id: 'link-2', name: 'output' }, adds, parts),
        ...attachSteps(targets, 'B', 'the drive crank pin', adds, parts),
        ...attachSteps(targets, 'C', 'the output crank pin', adds, parts)
    ];
};

/** The character's own joints take the kit's pins, which are on the parts list: one step joins them. */
const joinCharacterSteps = (jointPins: readonly string[], leftApart: readonly string[]): StepDraft[] => jointPins.length ? [{
    phase: 'join',
    label: 'Join the character',
    instruction: [jointPins.length === 1
        ? "Pin the character's parts together at one joint. It should turn freely."
        : `Pin the character's parts together at ${jointPins.length} joints. Each should turn freely.`, ...leftApart].join(' '),
    // One name per pin, so the step reads "13 × Pin…".
    partNames: [...jointPins],
    groundHoles: []
}] : [];

/** One step per still part, named for it, with what holds it in front of the mechanism in each of its holes (`standParts`). */
const characterSteps = (pins: readonly KitCharacterPinV1[], held: readonly MechanismPart[], canStand: boolean): StepDraft[] => {
    const pinned = pins.filter(isPinned);
    return [...new Set(pins.map(({ partName }) => partName))].map((part): StepDraft => {
        const own = pinned.filter(({ partName }) => partName === part);
        const fixes = { phase: 'fix' as const, pieceIds: [...new Set(pins.filter(({ partName }) => partName === part).map(({ partId }) => partId))], label: `Fix ${part}` };
        if (!own.length) return {
            ...fixes, partNames: [part], groundHoles: [],
            instruction: `Hold ${part} in front of the mechanism at its marks on the layout sheet.${canStand ? '' : ' The kit has no part for this.'}`
        };
        const beamHoles = own.flatMap(({ groundHole }) => groundHole ?? []).sort((a, b) => a - b);
        const crossHoles = own.flatMap(({ crossHole }) => crossHole ?? []);
        const [ground, inGround] = beamHoles.length ? ['ground-beam', beamHoles] : crossHoles.length ? ['cross-beam', crossHoles] : ['board', own.map(({ boardHole }) => boardHole!)];
        const holes = holesPhrase(ground, inGround);
        const each = own.length > 1 ? ' on each' : '';
        const parts = held.filter(({ on }) => own.some(pin => on[0] === `T${pinned.indexOf(pin) + 1}`));
        const spacers = parts.filter(({ kind }) => kind === 'spacer');
        const keepers = parts.find(({ kind, extras }) => kind === 'pin' && extras);
        const instruction = !spacers.length && keepers ? `Put ${part} on ${keepers.name}s through ${holes}, in front of the mechanism. ${
            `Wrap a ${keepers.extras![0].toLowerCase()} around each one behind ${part} and one in front of it, so that it stays there.`}`
            : !spacers.length ? `Pin ${part} to ${holes}, in front of the mechanism.`
            : `Put ${part} on ${each ? 'axles' : 'an axle'} through ${holes}, with ${countedKeepers(spacers[0].name, spacers.length / own.length)} behind it${each}.${
                keepInPlace(keepers!, ground.replace('ground-', '').replace('-', ' '), part, each)}`;
        return { ...fixes, instruction, partNames: [part, ...parts.flatMap(({ name, extras = [] }) => [name, ...extras])], groundHoles: beamHoles, ...(crossHoles.length ? { crossHoles } : {}) };
    });
};

/** The two beams that make the ground reach under a still part, and the pins that make them stiff. */
const frameSteps = ({ frame }: KitBuildV1): StepDraft[] => {
    if (!frame) return [];
    const [cross, brace] = frame.beams;
    const [atGround, braced, corner] = frame.joints;
    return [
        {
            phase: 'ground', label: 'Add cross beam', beamIds: [cross.id], groundHoles: holesOf(atGround), crossHoles: [atGround.crossHole!], partNames: [cross.name, atGround.pin],
            instruction: `Pin hole ${atGround.crossHole} of ${counted(cross.holes, 'hole beam')} behind ground-beam hole ${atGround.groundHole}. Line it up with the layout sheet.`
        },
        {
            phase: 'ground', label: 'Add brace', beamIds: [brace.id], groundHoles: holesOf(braced), crossHoles: [corner.crossHole!], partNames: [brace.name, corner.pin, braced.pin],
            instruction: `Behind both, pin hole ${corner.braceHole} of ${counted(brace.holes, 'hole beam')} to cross-beam hole ${corner.crossHole} and hole ${braced.braceHole} to ground-beam hole ${braced.groundHole}. ${
                'At the ground beam, leave room for one beam between them.'} No pin may stand out in front.`
        }
    ];
};

/** The steps that build the mechanism, and the part a student turns to test it. */
const mechanismSteps = (build: KitBuildV1, type: KitMechanismType, targets: readonly KitStepTarget[], parts: readonly MechanismPart[]) => {
    const adds = addsFrom(parts);
    switch (type) {
    case '4bar': return { steps: fourBarSteps(build, targets, adds, parts), drive: 'the input beam' };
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
    const each = (items: ReadonlyArray<{ name: string; quantity: number }>) => items.flatMap(({ name, quantity }) => Array<string>(quantity).fill(name));
    const standParts = each(stand);
    const drafts: StepDraft[] = [
        {
            phase: 'gather',
            label: 'Gather parts',
            instruction: 'Get every part on the parts list.',
            partNames: each([...build.parts, ...build.printed]),
            groundHoles: []
        },
        ...(ground?.kind === 'beam' ? [{
            phase: 'ground' as const,
            label: 'Set up ground beam',
            instruction: standParts.length
                ? `Fix ${counted(ground.holes, 'hole beam')} to its stand. Line it up with the outline on the layout sheet.`
                : `Lay ${counted(ground.holes, 'hole beam')} on its outline on the layout sheet.`,
            partNames: [ground.name, ...standParts],
            groundHoles: ground.usedHoles
        }] : []),
        ...frameSteps(build),
        // The character is joined first, up to the joints that are on the mechanism, so the steps after it attach and fix it.
        ...joinCharacterSteps(characterJointPins, leftApart),
        ...mechanism.steps,
        ...characterSteps(build.characterPins, held, canStand),
        {
            phase: 'turn',
            label: 'Test motion',
            instruction: `Turn ${mechanism.drive} slowly.${hasPath && targets.length ? ` ${listWords(targets.map(({ name }) => name))} should move as shown.` : ''}`,
            partNames: [],
            groundHoles: []
        }
    ];
    return drafts.map((draft, index) => ({ id: `kit-step-${index + 1}`, order: index + 1, phase: 'build', ...draft }));
};
