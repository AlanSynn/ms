import type { MechanismType } from '../types';
import {
    MECHANISM_QUESTIONS,
    type ClassroomAssessmentKind,
    type ClassroomAssessmentPrompt,
    type ClassroomAssessmentStage
} from './classroomQuestions';
import { ALL_MECHANISM_TYPES, MECHANISM_TEMPLATE_LIBRARY } from './mechanismTemplates';
import {
    DEFAULT_CLASSROOM_ASSESSMENT_KEY,
    isClassroomAssessmentKey,
    normalizeClassroomAssessmentKey,
    type ClassroomAssessmentKey
} from './questionSets';

export interface ClassroomAssessmentBundle {
    key: ClassroomAssessmentKey;
    label: string;
    prompts: Record<MechanismType, ClassroomAssessmentPrompt[]>;
}

export interface ResolvedClassroomAssessmentBundle {
    requestedKey: string;
    activeKey: ClassroomAssessmentKey;
    isFallback: boolean;
    bundle: ClassroomAssessmentBundle;
}

export interface ClassroomMechanismUseExample {
    mechanismType: MechanismType;
    label: string;
    useCase: string;
    /** What a teacher should see happen (landing page). It can answer the question, so students never see it. */
    watchFor: string;
    /** Where a student should look. It never says what happens there. */
    lookAt: string;
    generatedSummary: string;
    clipSlot: 'generated-loop';
    optionalVideoSource?: 'youtube-nocookie';
    youtubeId?: string;
    reviewed: boolean;
}

export const CLASSROOM_COPY = {
    assessmentPrefix: 'Check',
    cueTitle: 'Motion',
    useExampleTitle: 'Use example',
    useExamplePrefix: 'Where',
    watchExample: 'Watch video',
    generatedLoopLabel: 'Generated loop',
    videoUnavailable: 'Video unavailable. Use the generated loop.',
    videoOptional: 'Optional video. Use the generated loop if it does not load.'
} as const;

export const formatClassroomAssessmentPrompt = (assessment: ClassroomAssessmentPrompt) =>
    `${CLASSROOM_COPY.assessmentPrefix}: ${assessment.prompt}`;

export const formatClassroomUseExampleLabel = (example: ClassroomMechanismUseExample) =>
    `${CLASSROOM_COPY.useExamplePrefix}: ${example.useCase}`;

/** What a question says that has no Try, Look and hint of its own: those of its mechanism. */
const mechanismCues = (type: MechanismType): Pick<ClassroomAssessmentPrompt, 'tryThis' | 'lookAt' | 'hint'> => {
    const { tryThis, commonHint } = MECHANISM_TEMPLATE_LIBRARY[type].classroomSensemaking;
    return { tryThis, lookAt: MECHANISM_USE_EXAMPLES[type].lookAt, hint: commonHint };
};

type AskedMechanism = keyof typeof MECHANISM_QUESTIONS;

const isAsked = (type: MechanismType): type is AskedMechanism => type in MECHANISM_QUESTIONS;

/** The mechanisms that only old projects have ask one question each. */
const olderMechanismPrompt = (type: Exclude<MechanismType, AskedMechanism>): ClassroomAssessmentPrompt => {
    const prompts: Record<typeof type, [string, string, string]> = {
        crank: ['Which part turns all the way around?', 'The driver crank turns around the fixed board pin.', 'driver crank rotates around one fixed pin'],
        piston: ['Which part moves in a straight line?', 'The slider or piston moves straight in the guide.', 'slider travels back and forth in one line'],
        yoke: ['Where does circular motion become side-to-side motion?', 'The pin pushes the yoke slot from side to side.', 'pin slides inside the slot while the yoke moves'],
        'quick-return': ['Which direction moves back faster?', 'The return stroke moves faster than the working stroke.', 'one stroke has a shorter quick return'],
        '5bar': ['Which two arms drive the point?', 'Both driver arms guide the same moving point.', 'two drivers meet at one follower point'],
        '6bar': ['Which extra link changes the path shape?', 'The added link bends the motion through another rocker.', 'extra rocker changes the output path'],
        cam: ['Where does the follower touch the cam?', 'The follower rides on the cam edge.', 'follower height follows the cam edge'],
        'rack-pinion': ['Which part moves straight when the gear turns?', 'The rack moves straight as the pinion rotates.', 'gear teeth push the rack along a line'],
        planetary_gear: ['Which part carries the planet gears?', 'The carrier moves the planet gears around the sun gear.', 'planets orbit around the center gear']
    };
    const [prompt, expectedAnswer, evidenceCue] = prompts[type];
    return { stage: 'foundry', kind: 'prediction', prompt, ...mechanismCues(type), expectedAnswer, evidenceCue };
};

const questionsFor = (type: MechanismType): readonly ClassroomAssessmentPrompt[] =>
    isAsked(type) ? MECHANISM_QUESTIONS[type] : [olderMechanismPrompt(type)];

const journalPromptsFor = (type: MechanismType): ClassroomAssessmentPrompt[] => [
    {
        stage: 'foundry',
        kind: 'observation',
        prompt: `What changed in the ${MECHANISM_USE_EXAMPLES[type].useCase.toLowerCase()} motion?`,
        ...mechanismCues(type),
        expectedAnswer: 'Name one motion change and one visible cause.',
        evidenceCue: MECHANISM_USE_EXAMPLES[type].generatedSummary
    },
    {
        stage: 'assembly',
        kind: 'reflection',
        prompt: 'What should move freely after this step?',
        ...mechanismCues(type),
        expectedAnswer: 'The moving link, gear, or follower should move without jamming.',
        evidenceCue: 'moving parts can be tested by hand after assembly'
    }
];

const buildPromptMap = (factory: (type: MechanismType) => ClassroomAssessmentPrompt[]) =>
    Object.fromEntries(ALL_MECHANISM_TYPES.map(type => [type, factory(type)])) as Record<MechanismType, ClassroomAssessmentPrompt[]>;

export const MECHANISM_USE_EXAMPLES: Record<MechanismType, ClassroomMechanismUseExample> = {
    crank: {
        mechanismType: 'crank',
        label: 'Crank',
        useCase: 'hand-crank toy',
        watchFor: 'one pin stays fixed while the handle turns around it',
        lookAt: 'each part, for one full turn',
        generatedSummary: 'A crank is the simple handle that starts a repeating motion.',
        clipSlot: 'generated-loop',
        optionalVideoSource: 'youtube-nocookie',
        youtubeId: 'i4nA_jRqb8c',
        reviewed: true
    },
    '4bar': {
        mechanismType: '4bar',
        label: 'Four-bar linkage',
        useCase: 'waving hand',
        watchFor: 'two board pivots stay still while the end swings',
        lookAt: 'each pivot, for one full turn',
        generatedSummary: 'Two fixed pivots guide a moving link through a smooth swing.',
        clipSlot: 'generated-loop',
        optionalVideoSource: 'youtube-nocookie',
        youtubeId: '1Ty_1LF3Qv0',
        reviewed: true
    },
    piston: {
        mechanismType: 'piston',
        label: 'Slider crank',
        useCase: 'bicycle pump',
        watchFor: 'the slider cannot wander; it stays on one line',
        lookAt: 'each part, for one full turn',
        generatedSummary: 'A rotating crank pushes a slider back and forth in a guide.',
        clipSlot: 'generated-loop',
        optionalVideoSource: 'youtube-nocookie',
        youtubeId: 'kfLg2EmP6mM',
        reviewed: true
    },
    yoke: {
        mechanismType: 'yoke',
        label: 'Scotch yoke',
        useCase: 'side-to-side shaker',
        watchFor: 'the pin slides inside the slot instead of pulling a link',
        lookAt: 'where the parts touch',
        generatedSummary: 'A pin in a slot turns rotation into a short back-and-forth slide.',
        clipSlot: 'generated-loop',
        optionalVideoSource: 'youtube-nocookie',
        youtubeId: 'QZ2XFTblrC8',
        reviewed: true
    },
    'quick-return': {
        mechanismType: 'quick-return',
        label: 'Quick return',
        useCase: 'shaping tool',
        watchFor: 'one direction takes more time than the return direction',
        lookAt: 'the output, going and coming back',
        generatedSummary: 'The link placement makes one stroke slow and the return stroke fast.',
        clipSlot: 'generated-loop',
        optionalVideoSource: 'youtube-nocookie',
        youtubeId: 'yfmUSm4y43k',
        reviewed: true
    },
    '5bar': {
        mechanismType: '5bar',
        label: 'Five-bar linkage',
        useCase: 'drawing robot',
        watchFor: 'two driver arms meet at one moving point',
        lookAt: 'each arm, for one full turn',
        generatedSummary: 'Two arms cooperate to place one point on a larger path.',
        clipSlot: 'generated-loop',
        optionalVideoSource: 'youtube-nocookie',
        youtubeId: 'T5bNC5dvRuU',
        reviewed: true
    },
    '6bar': {
        mechanismType: '6bar',
        label: 'Six-bar linkage',
        useCase: 'folding lift',
        watchFor: 'the extra link changes the shape of the final path',
        lookAt: 'the links near the moving point',
        generatedSummary: 'A second linkage layer reshapes a simple swing into a richer path.',
        clipSlot: 'generated-loop',
        optionalVideoSource: 'youtube-nocookie',
        youtubeId: 'AQrbUvOpwCY',
        reviewed: true
    },
    cam: {
        mechanismType: 'cam',
        label: 'Cam follower',
        useCase: 'bobbing head',
        watchFor: 'the follower rises where the cam edge bulges out',
        lookAt: 'the follower, for one full turn',
        generatedSummary: 'The shape of the cam edge decides when the follower lifts.',
        clipSlot: 'generated-loop',
        optionalVideoSource: 'youtube-nocookie',
        youtubeId: 'HsXWewecMLE',
        reviewed: true
    },
    'rack-pinion': {
        mechanismType: 'rack-pinion',
        label: 'Rack and pinion',
        useCase: 'sliding door',
        watchFor: 'gear teeth push a straight rack instead of another wheel',
        lookAt: 'where the teeth touch',
        generatedSummary: 'A gear turns, and its teeth push a straight rail forward or back.',
        clipSlot: 'generated-loop',
        optionalVideoSource: 'youtube-nocookie',
        youtubeId: 'SwUqCod40jI',
        reviewed: true
    },
    gear: {
        mechanismType: 'gear',
        label: 'Gear train',
        useCase: 'toy gearbox',
        watchFor: 'touching gears spin in opposite directions',
        lookAt: 'where the teeth touch',
        generatedSummary: 'Meshed teeth pass rotation from one gear to the next.',
        clipSlot: 'generated-loop',
        optionalVideoSource: 'youtube-nocookie',
        youtubeId: '4ROtKKuSaBI',
        reviewed: true
    },
    gear_linkage: {
        mechanismType: 'gear_linkage',
        label: 'Gear linkage',
        useCase: 'timed waving pair',
        watchFor: 'gear timing moves the linkage point at the right moment',
        lookAt: 'the pins that join the links to the gears',
        generatedSummary: 'Gears keep timing while links turn that timing into a path.',
        clipSlot: 'generated-loop',
        optionalVideoSource: 'youtube-nocookie',
        youtubeId: 'G8_vpKH0Wx0',
        reviewed: true
    },
    planetary_gear: {
        mechanismType: 'planetary_gear',
        label: 'Planetary gear',
        useCase: 'drill gearbox',
        watchFor: 'planet gears orbit around the center while they spin',
        lookAt: 'the middle of each planet gear',
        generatedSummary: 'Several gears share one small space to change speed or direction.',
        clipSlot: 'generated-loop',
        optionalVideoSource: 'youtube-nocookie',
        youtubeId: 'ARd-Om2VyiE',
        reviewed: true
    }
};

/** For each question of a set: the step that it fits, and its kind. */
const questionSet = (
    key: ClassroomAssessmentKey,
    label: string,
    ...asked: Array<readonly [ClassroomAssessmentStage, ClassroomAssessmentKind]>
): ClassroomAssessmentBundle => ({
    key,
    label,
    prompts: buildPromptMap(type => {
        const questions = questionsFor(type);
        // A mechanism without a question of a kind asks its first one, and asks it once.
        return [...new Set(asked.map(([stage, kind]) =>
            questions.find(question => question.stage === stage && question.kind === kind) ?? questions[0]))];
    })
});

/**
 * At most three questions for a mechanism, in the order in which the card counts them. Foundry, Design and Assembly each
 * open on the first one that fits them, or on the first of all.
 */
export const CLASSROOM_ASSESSMENT_BUNDLES: Record<ClassroomAssessmentKey, ClassroomAssessmentBundle> = {
    default: questionSet('default', 'Usual questions', ['foundry', 'prediction'], ['design', 'comparison']),
    'predict-then-test': questionSet('predict-then-test', 'Predict, then test',
        ['foundry', 'prediction'], ['foundry', 'observation'], ['design', 'comparison']),
    'compare-two-designs': questionSet('compare-two-designs', 'Compare two designs',
        ['foundry', 'comparison'], ['design', 'comparison'], ['assembly', 'debugging']),
    'observe-and-explain': questionSet('observe-and-explain', 'Observe and explain',
        ['foundry', 'observation'], ['design', 'comparison']),
    'diagnose-the-build': questionSet('diagnose-the-build', 'Diagnose the build', ['assembly', 'debugging']),
    'motion-journal': { key: 'motion-journal', label: 'Motion journal', prompts: buildPromptMap(journalPromptsFor) },
    'no-questions': questionSet('no-questions', 'No questions')
};

export const resolveClassroomAssessmentBundle = (key: unknown): ResolvedClassroomAssessmentBundle => {
    const requestedKey = normalizeClassroomAssessmentKey(key);
    const bundle = CLASSROOM_ASSESSMENT_BUNDLES[isClassroomAssessmentKey(requestedKey) ? requestedKey : DEFAULT_CLASSROOM_ASSESSMENT_KEY];
    return {
        requestedKey,
        activeKey: bundle.key,
        isFallback: bundle.key !== requestedKey,
        bundle
    };
};

/** The question that fits a step, or the set's first one. */
export const classroomAssessmentFor = (
    mechanismType: MechanismType,
    key: unknown,
    stage?: ClassroomAssessmentStage
): ClassroomAssessmentPrompt | undefined => {
    const prompts = resolveClassroomAssessmentBundle(key).bundle.prompts[mechanismType];
    return prompts.find(item => item.stage === stage) ?? prompts[0];
};

/** Which question, for whatever mechanism: the step that it fits and its kind. */
export type QuestionChoice = Pick<ClassroomAssessmentPrompt, 'stage' | 'kind'>;

/** The kinds that a teacher or a student can choose from. Reflect belongs to the journal. */
const CHOSEN_KINDS: readonly ClassroomAssessmentKind[] = ['prediction', 'comparison', 'observation', 'debugging'];

/** What the question card of a step shows, or nothing for a set without questions. */
export const questionCardFor = (
    mechanismType: MechanismType,
    key: unknown,
    stage: 'foundry' | 'design',
    choice?: QuestionChoice
) => {
    const set = resolveClassroomAssessmentBundle(key).bundle.prompts[mechanismType].filter(({ kind }) => kind !== 'reflection');
    if (!set.length) return undefined;
    const all = [...set, ...questionsFor(mechanismType)];
    const question = all.find(item => item.stage === choice?.stage && item.kind === choice.kind)
        ?? set.find(item => item.stage === stage)
        ?? set[0];
    const place = set.indexOf(question);
    return {
        question,
        /** Its place in the set, from 1, or 0 for a question that is not in it. */
        number: place + 1,
        count: set.length,
        /** After a question that is not in the set, the set begins again. */
        next: set[place + 1],
        /** One question of each kind, and of two the one that fits the step. */
        kinds: CHOSEN_KINDS.flatMap(kind => {
            const ofKind = all.filter(item => item.kind === kind);
            return ofKind.find(item => item.stage === stage) ?? ofKind[0] ?? [];
        })
    };
};

export const classroomUseExampleFor = (mechanismType: MechanismType) => MECHANISM_USE_EXAMPLES[mechanismType];

export const youtubeNoCookieEmbedUrl = (youtubeId: string) => {
    const safeId = /^[A-Za-z0-9_-]{6,32}$/.test(youtubeId) ? youtubeId : '';
    return safeId ? `https://www.youtube-nocookie.com/embed/${safeId}` : undefined;
};
