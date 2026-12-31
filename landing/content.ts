// What the home page and the pages beside it say. Guides, teacher notes, and mechanisms
// come from the app's own registries, so the pages and the app always offer the
// same guides; enabling a guide adds its card to the guides page (and its screenshot
// must be captured, see docs/landing-page.md). Pure data: scripts/build-landing.ts
// writes the files these entries name.
import { CLASSROOM_LESSONS, hasOwnFigure, type ClassroomLessonId } from '../utils/project';
import { CLASSROOM_ASSESSMENT_BUNDLES, MECHANISM_USE_EXAMPLES } from '../utils/classroomContent';
import { ENABLED_MECHANISM_TYPES, isMechanismTypeEnabled } from '../utils/mechanismTemplates';
import type { StageIconName } from '../components/stages/stageLayout';

export const APP_HREF = 'app/';
export const IMAGE_DIR = 'landing/images/';
export const DOWNLOAD_DIR = 'landing/downloads/';
export const KIT_DIR = 'landing/kit/';
export const JOURNAL_KEY = 'motion-journal';

export type LandingImage = { file: string; width: number; height: number; alt: string };

// Real screenshots of the production app (scripts/capture-landing-images.ts
// writes them at exactly these sizes) and one render of a real cut sheet.
export const LANDING_IMAGES = {
  hero: {
    file: 'app-path.webp', width: 1366, height: 732,
    alt: 'MotionCraft open on the Waving arm example in Path: a paper character in bright colors with yellow joint pins, and the violet path its raised right hand will follow.',
  },
  assembly: {
    file: 'assembly-steps.webp', width: 958, height: 676,
    alt: 'Assembly in MotionCraft: the numbered build steps, the four-bar linkage in 3D on the board, and step 2, Set ground pivots, which names the board holes and the order to stack the parts.',
  },
  cutSheet: {
    file: 'cut-sheet-waving-arm.webp', width: 510, height: 660,
    alt: 'The Waving arm cut sheet: the character\'s fourteen body parts with their marked holes, laid out on one Letter page.',
  },
} satisfies Record<string, LandingImage>;

// One image per enabled guide: its Blueprint build drawing.
export const EXAMPLE_IMAGES: Record<string, LandingImage> = {
  'flying-bird': {
    file: 'example-flying-bird.webp', width: 720, height: 720,
    alt: 'Flying bird build drawing: an orange bird fastened to the middle link of a four-bar linkage on the 15 by 15 hole board, and the violet loop it follows.',
  },
  'waving-arm': {
    file: 'example-waving-arm.webp', width: 720, height: 720,
    alt: 'Waving arm build drawing: the character on the 15 by 15 hole board, with a four-bar linkage joined to the right arm and the violet arc the hand follows.',
  },
  'walking-leg': {
    file: 'example-walking-leg.webp', width: 720, height: 720,
    alt: 'Walking leg build drawing: the character on the 15 by 15 hole board, with a four-bar linkage joined to a lower leg and the violet path the foot follows.',
  },
  'stepping-tiger': {
    file: 'example-stepping-tiger.webp', width: 720, height: 720,
    alt: 'Stepping tiger build drawing: an orange tiger with black stripes on the 15 by 15 hole board, with a four-bar linkage joined to a front leg and the violet loop the paw follows.',
  },
  'elephant-trunk': {
    file: 'example-elephant-trunk.webp', width: 720, height: 720,
    alt: 'Elephant trunk build drawing: a blue elephant on the 15 by 15 hole board, with a four-bar linkage joined to its trunk and the violet path the tip of the trunk follows.',
  },
  'spin-gears': {
    file: 'example-spin-gears.webp', width: 720, height: 720,
    alt: 'Spin gears build drawing: the character on the 15 by 15 hole board, with a small gear meshed with a large one beside its arm, and the violet path the hand follows.',
  },
};

export type ClassroomPhoto = LandingImage & { caption: string };
export type ClassroomStudy = {
  lead: string;
  /** The home page's line about the study. */
  short: string;
  stats: ReadonlyArray<{ value: string; label: string }>;
  photos: readonly ClassroomPhoto[];
  note: string;
  quotes: ReadonlyArray<{ lead: string; quote: string; by: string }>;
};

// The classroom study MotionCraft grew from (docs/landing-page.md, "Classroom
// study"): four K-8 STEM teachers helped design it, then three of them taught
// with an earlier version. Every number and quote comes from that study; change
// one only from it. The photos are the study's classroom photos with faces,
// names, and class documents hidden, so they are never recaptured.
export const CLASSROOM_STUDY: ClassroomStudy = {
  lead: 'Four K–8 STEM teachers helped design MotionCraft. Three of them then taught with an earlier version, and all three said they would use it again.',
  short: 'Three teachers taught 129 students in grades 6 and 8 with an earlier version, and all three said they would use it again.',
  stats: [
    { value: '129', label: 'students, in groups of two or three' },
    { value: '4', label: 'classes, in grades 6 and 8' },
    { value: '2', label: 'schools' },
    { value: '3–4', label: 'class periods for a project' },
  ],
  photos: [
    {
      file: 'classroom-drawing.webp', width: 432, height: 324, caption: 'Drawing the character',
      alt: 'A student\'s pencil drawing of a jointed character on paper, beside a Chromebook open to the same character in an earlier version of MotionCraft.',
    },
    {
      file: 'classroom-path.webp', width: 432, height: 324, caption: 'Drawing the arm\'s path',
      alt: 'Two students, seen from behind, at a classroom computer drawing the path a character\'s raised arm will follow in an earlier version of MotionCraft.',
    },
    {
      file: 'classroom-links.webp', width: 432, height: 324, caption: 'Matching links to the screen',
      alt: 'A student holds two wooden links pinned together beside a keyboard, checking them against the linkage on the computer screen.',
    },
    {
      file: 'classroom-activity-sheet.webp', width: 432, height: 324, caption: 'With the teacher\'s activity sheet',
      alt: 'Three students at a computer lab desk, a mechanism on the monitor and the teacher\'s activity sheet on a Chromebook, with faces and the sheet blurred.',
    },
    {
      file: 'classroom-cutting.webp', width: 432, height: 324, caption: 'Cutting parts, joining links',
      alt: 'Students work together in a computer lab: one cuts out the paper character\'s parts while another sets wooden links on the hole board. Faces are blurred.',
    },
    {
      file: 'classroom-board.webp', width: 432, height: 324, caption: 'Starting the build',
      alt: 'Two students start a build on the wooden hole board, with a science folder, notebooks, and a Chromebook on the table.',
    },
    {
      file: 'classroom-fastening.webp', width: 432, height: 324, caption: 'Pinning the character to its links',
      alt: 'Hands fasten a white paper character to wooden links on the hole board with brass paper fasteners.',
    },
    {
      file: 'classroom-parts.webp', width: 432, height: 324, caption: 'Laying out the character\'s parts',
      alt: 'Students arrange the colored paper parts of their character on the hole board, with more cut-out parts spread across the table.',
    },
    {
      file: 'classroom-automaton.webp', width: 432, height: 324, caption: 'A finished automaton',
      alt: 'A finished automaton: a student\'s colored paper character pinned to the hole board, its raised arm joined to wooden links.',
    },
  ],
  note: 'Photos from these classes, with faces and names hidden. The screens show the earlier version.',
  // Verbatim from the teachers' messages and interviews; the words outside the
  // quotation marks are the study's, not the teacher's.
  quotes: [
    { lead: 'Students', quote: 'really like the simulation.', by: 'Grade 6 STEAM teacher' },
    { lead: '', quote: 'We split the class into roles, computer scientists and graphic designers.', by: 'Grade 6 STEAM teacher' },
    { lead: 'Students', quote: 'stayed on it.', by: 'Grade 8 engineering teacher' },
  ],
};

// The workflow as the app's rail names it, in order (Project and Options are
// files and settings, not steps of a build).
export const LANDING_STEPS: ReadonlyArray<{ stage: StageIconName; title: string; text: string }> = [
  { stage: 'character', title: 'Character', text: 'Pick a character and set its joints.' },
  { stage: 'path', title: 'Path', text: 'Draw the motion a hand or foot should follow.' },
  { stage: 'foundry', title: 'Foundry', text: 'Choose a linkage or gears and watch it move.' },
  { stage: 'design', title: 'Design', text: 'Fit the mechanism to the drawn motion.' },
  { stage: 'blueprint', title: 'Blueprint', text: 'Download the build PDF and cut sheets.' },
  { stage: 'assembly', title: 'Assembly', text: 'Build it on the board, one step at a time.' },
];

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const youtubeWatchUrl = (id: string) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;

export const enabledLessons = () => CLASSROOM_LESSONS.filter(lesson => isMechanismTypeEnabled(lesson.mechanismType));

export const exampleDownloads = (id: string) => ({
  pdf: `${DOWNLOAD_DIR}motioncraft-${id}-cut-sheet.pdf`,
  svg: `${DOWNLOAD_DIR}motioncraft-${id}-cut-sheet.svg`,
});

export const landingExamples = () => enabledLessons().map(lesson => {
  const image = EXAMPLE_IMAGES[lesson.id];
  if (!image) throw new Error(`The guide ${lesson.id} has no landing screenshot. Capture one (docs/landing-page.md).`);
  const mechanism = MECHANISM_USE_EXAMPLES[lesson.mechanismType];
  return {
    id: lesson.id,
    title: lesson.label,
    outcome: lesson.outcome,
    change: lesson.changeCue,
    build: lesson.buildCue,
    href: `${APP_HREF}?lesson=${lesson.id}`,
    image,
    downloads: exampleDownloads(lesson.id),
    mechanism: mechanism.label,
    notes: [
      ['Big idea', lesson.sensemaking.teacherTakeaway],
      ['Try this', lesson.sensemaking.tryThis],
      ['Ask', lesson.sensemaking.studentCheck],
      ['Listen for', lesson.sensemaking.expectedAnswer],
      ['Look for', sentence(lesson.sensemaking.evidenceCue)],
    ] as const,
  };
});

/** The three guides on the home page: a linkage that carries a whole figure, one that moves a part of it, and gears. */
export const HOME_GUIDES: readonly ClassroomLessonId[] = ['flying-bird', 'elephant-trunk', 'spin-gears'];
export const homeGuides = () => HOME_GUIDES.map(id => landingExamples().find(example => example.id === id)!);

/** The guides with the character that everybody starts with: the studies compare how its limbs and its cut parts are shown. */
export const characterExamples = () => landingExamples().filter(({ id }) => !hasOwnFigure(id));

export const landingMechanisms = () => ENABLED_MECHANISM_TYPES.map(type => {
  const example = MECHANISM_USE_EXAMPLES[type];
  return {
    type,
    label: example.label,
    summary: example.generatedSummary,
    seenIn: sentence(example.useCase),
    watchFor: sentence(example.watchFor),
    video: example.reviewed && example.youtubeId ? youtubeWatchUrl(example.youtubeId) : undefined,
  };
});

export const landingJournal = () => {
  const bundle = CLASSROOM_ASSESSMENT_BUNDLES[JOURNAL_KEY];
  if (!bundle) throw new Error(`The ${JOURNAL_KEY} assessment bundle is missing.`);
  return { key: bundle.key, label: bundle.label };
};

/** `pdf` prints in its real size (scripts/kit-sheet-pdf.ts); a file without `source` is only that. */
export type LandingKitFile = { title: string; detail: string; size: string; pdf?: string } & ({ source: string; file: string } | { source?: undefined; file?: undefined });

// Kit sheets from fabrication/ (generated by fabrication/generate_fabrication_templates.py,
// except the 12 x 12 in laser layouts in fabrication/kit-print/), copied under
// clear names. Every part uses the 20 mm hole spacing and 4 mm holes of the board.
export const LANDING_KIT_GROUPS: ReadonlyArray<{ title: string; text: string; files: readonly LandingKitFile[] }> = [
  {
    title: 'Printer',
    text: 'Print the PDF on Letter paper at 100% scale (Actual size), then cut out the parts. Tape the four sheets of the board on cardboard. One sheet has one gear of each size, one link of each length, or eight spacers. Check the kit parts in Blueprint for how many copies to print: a gear linkage needs Gear set A two or three times.',
    files: [
      { title: 'Board on four sheets', detail: '15 × 15 holes, 20 mm apart', size: '4 × Letter', pdf: 'motioncraft-board-letter.pdf' },
      { title: 'Linkage set', detail: '3, 5, 7, and 9 hole links', size: 'Letter', source: 'fabrication/sheets/02-linkage-set.svg', file: 'motioncraft-linkage-set-letter.svg', pdf: 'motioncraft-linkage-set-letter.pdf' },
      { title: 'Gear set A', detail: '8, 24, and 40 tooth gears', size: 'Letter', source: 'fabrication/sheets/01-gear-set.svg', file: 'motioncraft-gear-set-a-letter.svg', pdf: 'motioncraft-gear-set-a-letter.pdf' },
      { title: 'Gear set B', detail: '56 tooth gear', size: 'Letter', source: 'fabrication/sheets/10-gear-set-large.svg', file: 'motioncraft-gear-set-b-letter.svg', pdf: 'motioncraft-gear-set-b-letter.pdf' },
      { title: 'Spacer set', detail: '10 mm spacers', size: 'Letter', source: 'fabrication/sheets/08-spacer-set.svg', file: 'motioncraft-spacer-set-letter.svg', pdf: 'motioncraft-spacer-set-letter.pdf' },
    ],
  },
  {
    title: 'Laser cutter',
    text: 'The board and parts sheets are 12 × 12 in. The large sheet holds three 24 tooth gears and two of every other gear and link.',
    files: [
      { title: 'Board', detail: '15 × 15 holes, 20 mm apart', size: '12 × 12 in', source: 'fabrication/kit-print/kit-12x12-sheet1-board.svg', file: 'motioncraft-board-12in.svg' },
      { title: 'Parts', detail: 'Gears, links, and 28 spacers', size: '12 × 12 in', source: 'fabrication/kit-print/kit-12x12-sheet2-parts-1x56t-max-linkages.svg', file: 'motioncraft-parts-12in.svg' },
      { title: 'Large sheet', detail: 'Gears, links, and 48 spacers', size: '500 × 420 mm', source: 'fabrication/complete-kit-cut-sheet.svg', file: 'motioncraft-parts-500x420mm.svg' },
    ],
  },
];
