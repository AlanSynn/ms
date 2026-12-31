// The ready lessons: a start (`?lesson=`), a set of questions (`&assessment=`) and pages to print. A lesson lives in its
// link and on paper, and nowhere else. The page `lessons/`, the home page, the teacher page, the pages of the lessons
// (`lessons/<id>/`) and the short addresses (`go/<word>/`) all read this list. docs/lessons.md says how to add one.
import type { ClassroomLessonId } from '../../utils/project';
import type { ClassroomAssessmentKey } from '../../utils/questionSets';

/** What a class opens. */
export type LessonStart = {
  /** `go/<word>` is the address for the board. It is on paper in classrooms, so a word never changes and never goes away. */
  word: string;
  /** The guide that opens. Without one, the app asks which project to go on with. */
  guide?: ClassroomLessonId;
  questions: ClassroomAssessmentKey;
  /** What this class is about, in a lesson of several classes. */
  title?: string;
  /**
   * Opens without the group's card, also in a class space: at a station people come and go, and where everybody makes a
   * project, a card would lead the second one to the project of the first.
   */
  cardless?: true;
};

/** A printed page, by its place in LESSON_SHEETS (landing/lessons/sheets.ts). */
export type LessonPage = { id: string; name: string; copies: string };

export type ReadyLesson = {
  id: string;
  title: string;
  /** What students do. */
  does: string;
  time: string;
  grades: string;
  groups: string;
  /** What to have on the tables besides the devices and the pages. */
  gather: string;
  kit: string;
  starts: readonly [LessonStart, ...LessonStart[]];
  /** In the order in which they print. */
  pages: readonly [LessonPage, ...LessonPage[]];
};

/** The files of this kit are on the page `kit/`. */
export const MOTIONCRAFT_KIT = 'MotionCraft kit';

const lessons = [
  {
    id: 'gears',
    title: 'Does a bigger gear make it faster?',
    does: 'Change one gear, predict what happens, and count the turns.',
    time: '45 minutes',
    grades: 'Grades 5 to 8',
    groups: 'Groups of two or three, one computer or iPad for each group',
    gather: 'A pencil for each group',
    kit: 'No kit',
    starts: [{ word: 'gears', guide: 'spin-gears', questions: 'predict-then-test' }],
    pages: [
      { id: 'gears-student', name: 'Student page', copies: 'one for each group' },
      { id: 'gears-paper', name: 'No-network page', copies: 'on the back of the student page' },
      { id: 'gears-teacher', name: 'Teacher card', copies: 'one for you' },
    ],
  },
  {
    id: 'wave',
    title: 'Which link makes the biggest wave?',
    does: 'Change one link, predict what happens, and measure the wave.',
    time: '45 minutes',
    grades: 'Grades 5 to 8',
    groups: 'Groups of two or three, one computer or iPad for each group',
    gather: 'A pencil and a strip of scrap paper for each group',
    kit: 'No kit',
    starts: [{ word: 'wave', guide: 'waving-arm', questions: 'predict-then-test' }],
    pages: [
      { id: 'wave-student', name: 'Student page', copies: 'one for each group' },
      { id: 'wave-teacher', name: 'Teacher card', copies: 'one for you' },
    ],
  },
  {
    id: 'idler',
    title: 'One more gear, another motion',
    does: 'Put a gear in or take one out, and predict the line that the links draw.',
    time: '45 minutes',
    grades: 'Grades 5 to 8',
    groups: 'Groups of two or three, one computer or iPad for each group',
    gather: 'A pencil for each group',
    kit: 'No kit',
    starts: [{ word: 'idler', guide: 'spin-gears', questions: 'compare-two-designs' }],
    pages: [
      { id: 'idler-student', name: 'Student page', copies: 'one for each group' },
      { id: 'idler-teacher', name: 'Teacher card', copies: 'one for you' },
    ],
  },
  {
    id: 'hand',
    title: 'Make the hand wave your way',
    does: 'Draw a wave and see how closely a machine can follow it.',
    time: '5 to 10 minutes at a station',
    grades: 'Grades 5 to 8, or visitors',
    groups: 'One to three people at a time, with a helper',
    gather: 'A computer or iPad for the station',
    kit: 'No kit',
    starts: [{ word: 'hand', guide: 'waving-arm', questions: 'no-questions', cardless: true }],
    pages: [{ id: 'hand-station', name: 'Station card and helper card', copies: 'one sheet, cut in half' }],
  },
  {
    id: 'catch',
    title: 'Catch a motion',
    does: 'Draw a motion you see on a trip, then give it to a character.',
    time: 'A trip, then 45 minutes',
    grades: 'Grades 5 to 8',
    groups: 'Groups of two or three, one computer or iPad for each group back at school',
    gather: 'A pencil and something hard to write on, for the trip',
    kit: 'No kit',
    starts: [{ word: 'catch', guide: 'waving-arm', questions: 'observe-and-explain' }],
    pages: [{ id: 'catch-student', name: 'Student page', copies: 'one for each group' }],
  },
  {
    id: 'us',
    title: 'From me to us',
    does: 'Everybody makes a motion. The group chooses one and builds it.',
    time: 'Three classes of 45 minutes',
    grades: 'Grades 5 to 8',
    groups: 'Groups of two or three, one computer or iPad for each student or each group',
    gather: 'Pencils. For the third class the kit, scissors, a tool that makes 4 mm holes, and envelopes',
    kit: MOTIONCRAFT_KIT,
    starts: [
      { word: 'mine', title: 'Class 1: everybody makes a motion', guide: 'waving-arm', questions: 'observe-and-explain', cardless: true },
      { word: 'choose', title: 'Class 2: the group chooses one', questions: 'compare-two-designs' },
      { word: 'build', title: 'Class 3: the group builds it', questions: 'diagnose-the-build' },
    ],
    pages: [
      { id: 'us-one', name: 'Group page', copies: 'one for each group' },
      { id: 'us-two', name: 'Back page', copies: 'on the back of the group page' },
      { id: 'us-teacher', name: 'Teacher card', copies: 'one for you' },
    ],
  },
] as const satisfies readonly ReadyLesson[];

export type LessonPageId = typeof lessons[number]['pages'][number]['id'];
export const READY_LESSONS: readonly ReadyLesson[] = lessons;

/** The three on the home page: the question that a turning linkage raises, the one that gears raise, and a whole project. */
const HOME_LESSONS: readonly string[] = ['wave', 'gears', 'us'] satisfies ReadonlyArray<typeof lessons[number]['id']>;
export const homeLessons = () => HOME_LESSONS.map(id => READY_LESSONS.find(lesson => lesson.id === id)!);

/** A class space has cards for its groups, and its teacher prints the pages that say so. */
export const asksForCard = ({ starts }: ReadyLesson) => starts.some(({ cardless }) => !cardless);

/** What a class sees over the code on the screen, and what a message shows for the address. */
export const startTitle = (lesson: ReadyLesson, { title }: LessonStart) => title ? `${lesson.title}. ${title}` : lesson.title;
