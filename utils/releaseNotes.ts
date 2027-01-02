import type { FeatureId } from './featureDestinations';
import { releasesUpTo, type ReleaseNoteRef } from './releaseNoteIndex';

export type ReleaseHighlight = {
  title: string;
  text: string;
  destination?: FeatureId;
  // New highlights require focused runtime screenshots. Optional only for the
  // four archived text-only exceptions pinned by the support contract test.
  // `size` is the file's own, in pixels: it holds the picture's place until the file arrives.
  image?: { path: string; size: readonly [number, number]; alt: string };
};
export type ReleaseNote = ReleaseNoteRef & {
  highlights: readonly ReleaseHighlight[];
};

// Append new entries here and add each ID and version to utils/releaseNoteIndex.ts.
// Preserve published IDs, content, and assets unless the owner explicitly requests
// removal. Older releases remain bundled and readable.
// Versions record when an update shipped, not which build may display it.
export const RELEASE_NOTES: readonly ReleaseNote[] = [{
  id: 'cut-line-v1',
  version: '0.0.40',
  highlights: [{
    title: 'Cut out what you draw',
    text: 'In Character, press Draw object. A line follows everything that you draw, and that is where you cut. Use Change shape to change the line yourself.',
    destination: 'character.drawObject',
    image: { path: 'release-notes/cut-line-v1.png', size: [1000, 500], alt: 'An orange fish with a blue tail on a sheet of paper. A thin line goes around the fish.' },
  }],
}, {
  id: 'head-in-front-v1',
  version: '0.0.38',
  highlights: [{
    title: 'A moving head in front of the body',
    text: 'With the MotionCraft kit, a head that nods stays in front of the body where the parts have room. In the elephant guide, press Draw path beside Make the head nod.',
    destination: 'path.addMotion',
    image: { path: 'release-notes/head-in-front-v1.png', size: [1000, 500], alt: 'An elephant that lifts its trunk and its head. The head with its pink ear is in front of the body, and the links that move it are behind.' },
  }],
}, {
  id: 'head-and-trunk-v1',
  version: '0.0.37',
  highlights: [{
    title: 'Move a head, and what hangs on it',
    text: 'With the MotionCraft kit, draw a path for a head and one for the trunk on it. Each gets its own mechanism, and the trunk goes along when the head nods.',
    destination: 'path.addMotion',
    image: { path: 'release-notes/head-and-trunk-v1.png', size: [1000, 500], alt: 'An elephant that lifts its trunk. A mechanism above it holds its head, and another one in front of its legs holds the end of the trunk.' },
  }],
}, {
  id: 'together-gallery-v1',
  version: '0.0.35',
  classSpace: true,
  highlights: [{
    title: 'Work on one project together',
    text: 'Press Invite others in Project and pass on the code. Up to six computers can change the project at the same time. A group with a card does not need a code.',
    destination: 'project.together',
    image: { path: 'release-notes/work-together-v1.png', size: [1000, 500], alt: 'Project with a code of six characters, Copy link, and who is here: Orange, you, and Purple in Path Editor. Beside it, the character that both work on.' },
  }, {
    title: 'Show your work in the gallery',
    text: 'Press Put in the gallery in Project. Your work moves there, and everyone can turn it and make a copy. A work of a class waits for its teacher.',
    destination: 'project.gallery',
    image: { path: 'release-notes/gallery-v1.png', size: [1000, 500], alt: 'Three works of the gallery: Magician who cheers, Gymnast who jumps and Someone who dances, each with its links and the button Make your own.' },
  }],
}, {
  id: 'pick-a-person-v1',
  version: '0.0.34',
  highlights: [{
    title: 'Pick a person and make them yours',
    text: 'Start with one of twelve people, or change the person in Character later. Your motions stay. Everything on them is painted, so you can paint over it.',
    destination: 'character.changePerson',
    image: { path: 'release-notes/pick-a-person-v1.png', size: [1000, 548], alt: 'Pictures of the plain figure and of people to start with, each with other hair, a face and clothes.' },
  }],
}, {
  id: 'builds-up-v1',
  version: '0.0.32',
  highlights: [{
    title: 'Pictures that build up with you',
    text: 'Each step in Assembly shows what is built so far, what comes next, and the name of the hole. First you join the character on the table, then you build the mechanism on the board.',
    destination: 'assembly.steps',
    image: { path: 'release-notes/builds-up-v1.png', size: [1000, 500], alt: 'Three steps of one build: the parts side by side, the first link on the board at hole H13, and the character in front of the finished mechanism at holes H6 and G9.' },
  }, {
    title: 'Pull a hand, and the arm follows',
    text: 'Drag a yellow joint in Character. The arm or the leg goes along as far as it reaches, and swings back when you let go. An object that you drew goes where you drag it, and stays.',
    destination: 'character.drawPaint',
    image: { path: 'release-notes/pull-hand-v1.png', size: [1000, 500], alt: 'A pointer holds the hand of the character. The arm folds at the elbow to follow it, and the body stays in place.' },
  }],
}, {
  id: 'one-each-v1',
  version: '0.0.31',
  highlights: [{
    title: 'One more path, one more mechanism',
    text: 'Draw a second path and press Add mechanism in Blueprint. The first mechanism stays as it is. To take a path away, press Delete path under More in Path.',
    destination: 'path.addMotion',
    image: { path: 'release-notes/add-mechanism-v1.png', size: [1000, 500], alt: 'Blueprint says Fix: Add a mechanism for Right foot, with the button Add mechanism. Beside it, a character with a mechanism on its left hand.' },
  }, {
    title: 'See all your mechanisms move together',
    text: 'Design shows every mechanism of your project at once. Press Fit to see the whole motion.',
    destination: 'design.mechanism',
    image: { path: 'release-notes/together-v1.png', size: [1000, 500], alt: 'Design with one character and two four-bar linkages, one that moves the left hand and one that moves the right foot.' },
  }, {
    title: 'Ready means the arm can reach',
    text: 'Fit motion goes only as far as an arm or a leg reaches. When a mechanism pulls too far, Blueprint says what to do before you cut.',
    destination: 'foundry.fitPath',
    image: { path: 'release-notes/in-reach-v1.png', size: [1000, 500], alt: 'A red note in Blueprint: Fix: use Fit motion for Left hand, or change its path. The mechanism pulls it too far. The button under it says Fit motion.' },
  }],
}, {
  id: 'tiger-elephant-v1',
  version: '0.0.30',
  highlights: [{
    title: 'A tiger that steps, an elephant that lifts its trunk',
    text: 'Two new guides, ready to build. All their edges are straight, so they are easy to cut with scissors. Each one prints on two pages.',
    destination: 'project.new',
    image: { path: 'release-notes/tiger-elephant-v1.png', size: [1000, 500], alt: 'A tiger that lifts a front paw and an elephant that lifts its trunk, each moved by a four-bar linkage.' },
  }, {
    title: 'Move any leg or tail',
    text: 'Each leg, tail and trunk folds in the middle. Pick one in Path and draw how it should move.',
    destination: 'path.draw',
    image: { path: 'release-notes/animal-joints-v1.png', size: [1000, 500], alt: 'Path with the tiger and its joints: the legs, the tail and the neck fold.' },
  }],
}, {
  id: 'natural-folds-v1',
  version: '0.0.29',
  highlights: [{
    title: 'Knees and elbows fold like yours',
    text: 'The leg of Walking leg bends its knee forward, and the elbow of Waving arm points down. A guide that you have changed stays as it is.',
    destination: 'project.new',
    image: { path: 'release-notes/natural-folds-v1.png', size: [1000, 500], alt: 'Two characters side by side. One waves with its elbow down. The other lifts its foot with its knee bent forward.' },
  }, {
    title: 'Press a knee to fold it the other way',
    text: 'The same works for an elbow. Path also says which joint follows the path and which one stays in place.',
    destination: 'path.draw',
    image: { path: 'release-notes/press-to-fold-v1.png', size: [1000, 500], alt: 'Path with the leg of the character and the panel beside it: Right foot follows the path, Right hip stays in place, and the Fold buttons Left and Right.' },
  }, {
    title: 'Two mechanisms in each other\'s way',
    text: 'When two mechanisms move parts into each other, Blueprint names the parts and says what to change, before you cut.',
    destination: 'design.mechanism',
    image: { path: 'release-notes/two-mechanisms-v1.png', size: [1000, 500], alt: 'A red note in Blueprint: Fix: change the path of Left foot. Left foot runs into Right foot. Beside it, a character with a mechanism on its left foot.' },
  }],
}, {
  id: 'ready-guides-v1',
  version: '0.0.28',
  highlights: [{
    title: 'Every guide opens ready to build',
    text: 'On both Letter boards, with the MotionCraft kit, LEGO Technic or DazzLinks. Choose another board or kit in Options, and a guide that you have not changed follows.',
    destination: 'options.preferences',
    image: { path: 'release-notes/ready-guides-v1.png', size: [1000, 589], alt: 'Walking leg in Blueprint on the board with 12 by 12 holes. It says Ready and lists the parts, and every pin of the mechanism is in a hole.' },
  }, {
    title: 'Parts that would run into each other',
    text: 'When one mechanism moves several parts, two of them can collide. MotionCraft now names them and says what to change, before you cut.',
    destination: 'design.mechanism',
    image: { path: 'release-notes/parts-collide-v1.png', size: [1000, 455], alt: 'A red note in Blueprint: Fix: choose another hole for Star. Star runs into Right hand. Beside it, a star on the link right below the hand.' },
  }, {
    title: 'A place for the body with your kit',
    text: 'With LEGO Technic or DazzLinks, a cross beam and a brace can now hold the body in front of the links. Assembly shows where they go.',
    destination: 'assembly.steps',
    image: { path: 'release-notes/body-on-kit-v1.png', size: [900, 643], alt: 'A build with LEGO beams from the front. A cross beam and a brace make a triangle with the ground beam, and two marked holes of the cross beam hold the body.' },
  }],
}, {
  id: 'clear-view-v1',
  version: '0.0.27',
  highlights: [{
    title: 'Nothing covers your work',
    text: 'The view buttons are now in one bar below the picture, always in the same place. Show has the grid, the paths and the arrows, and the sides to look from.',
    destination: 'stage.design',
    image: { path: 'release-notes/view-bar-v1.png', size: [1000, 445], alt: 'The bar below a character: Play, Start over, the slider, 2D, 3D, Fit and Show. The list of Show is open, with check marks at Grid, Your path and Mechanism path.' },
  }, {
    title: 'One mechanism can move several parts',
    text: 'In Design, press Another part, so that the same mechanism also moves a foot, the other hand or an object. You choose from the parts that can reach it.',
    destination: 'stage.design',
    image: { path: 'release-notes/several-parts-v1.png', size: [900, 699], alt: 'A character in Design. One four-bar behind it moves the right hand along an arc and the right foot around an oval.' },
  }, {
    title: 'A picture for every build step',
    text: 'The assembly guide in your Build PDF now shows each step: the part to add, its holes, and the order of everything on the fastener.',
    destination: 'blueprint.pdf',
    image: { path: 'release-notes/step-pictures-v1.png', size: [1000, 417], alt: 'Two printed steps. Each has a drawing of the links on the board, and beside it a side view of the fastener with its spacers.' },
  }],
}, {
  id: 'gears-between-v1',
  version: '0.0.27',
  highlights: [{
    title: 'Put gears between for new motions',
    text: 'A gear linkage can have gears between its two end gears. Fit motion tries them for your path, too. Some even draw a figure eight.',
    destination: 'foundry.fitPath',
    image: { path: 'release-notes/gears-between-v1.png', size: [900, 630], alt: 'A gear linkage in Foundry: three gears in a row and two links, whose joint follows a figure eight.' },
  }, {
    title: 'The body stands in front',
    text: 'The links now move behind the body, as in your build. The holes of the body are in new places, so print your character again.',
    destination: 'blueprint.customParts',
    image: { path: 'release-notes/body-in-front-v1.png', size: [1000, 630], alt: 'A character in 3D. Its body covers the links of the mechanism, and two fasteners hold the body.' },
  }, {
    title: 'Build an object that moves',
    text: 'Draw an object and fit its motion. Two fasteners hold it on the link, so it turns, too. Blueprint has the shape with its holes to cut.',
    destination: 'character.drawObject',
    image: { path: 'release-notes/moving-object-v1.png', size: [900, 630], alt: 'An orange bird on the middle link of a four-bar, beside the loop that it flies.' },
  }],
}, {
  id: 'kit-shapes-v1',
  version: '0.0.26',
  highlights: [{
    title: "Every step shows your kit's real parts",
    text: 'Links, gears and holes have the shape and size of the parts you build with, from Foundry to Assembly. Choose another kit in Options, Build with, and they all change.',
    destination: 'options.preferences',
    image: { path: 'release-notes/kit-shapes-v1.png', size: [1000, 412], alt: 'Part of a four-bar in Foundry, built with LEGO Technic beams: they have round ends and a row of large holes.' },
  }, {
    title: 'See your whole kit build from the front',
    text: 'With a kit such as LEGO, Blueprint and Assembly show the whole mechanism, and a number at every hole of the base. The numbers are new: print your kit sheet again.',
    destination: 'stage.blueprint',
    image: { path: 'release-notes/kit-front-v1.png', size: [1000, 320], alt: 'A LEGO beam with the numbers 1 to 15 at its holes. On it, a small drive gear turns a large output gear in front of the pale character.' },
  }, {
    title: 'Round tabs around the pins',
    text: 'Every pin hole in a body part has card all around it. A hand or a foot has a round tab for it. You see the shape that you cut.',
    destination: 'blueprint.customParts',
    image: { path: 'release-notes/round-tabs-v1.png', size: [1020, 396], alt: 'A pink hand on an orange arm. A round tab of the hand holds the pin hole between them.' },
  }],
}, {
  id: 'output-hole-v1',
  version: '0.0.25',
  highlights: [{
    title: 'Choose the hole for your part',
    text: 'A part can sit in any hole of the coupler, the middle link of a four-bar. Choose Output hole in Foundry or Design, or drag E along the link.',
    destination: 'stage.foundry',
    image: { path: 'release-notes/output-hole-v1.png', size: [1010, 452], alt: 'A four-bar in Foundry. E marks a hole of its middle link, and that hole follows a drawn loop.' },
  }, {
    title: 'Fit motion finds one you can build',
    text: 'For a four-bar, Fit motion picks links that you can cut out, build, and turn all the way round. When the best ones miss your path, it says by how much.',
    destination: 'foundry.fitPath',
    image: { path: 'release-notes/fit-distance-v1.png', size: [524, 240], alt: 'The button Use this mechanism, and below it the note: Up to 26 mm off your path.' },
  }, {
    title: 'Open MotionCraft without a connection',
    text: 'Use the app once with a connection, and this browser keeps it. After that the same address opens without one, and every step works, also Build PDF.',
    image: { path: 'release-notes/opens-offline-v1.png', size: [1000, 610], alt: 'The Start window, opened without a connection: Guide, Starter rig, Open Project, Character file, and Recover browser backup.' },
  }],
}, {
  id: 'keep-working-v1',
  version: '0.0.23',
  highlights: [{
    title: 'Keep working without a connection',
    text: 'When the connection drops, you can still open every step, edit, and save your project. What needs the connection tells you to try again.',
    image: { path: 'release-notes/no-connection-v1.png', size: [800, 400], alt: 'A notice that says No connection, with the buttons Close and Try again.' },
  }, {
    title: 'Import a large photo',
    text: 'Import object makes a large photo smaller so it fits, and stands a sideways photo upright.',
    image: { path: 'release-notes/large-photo-v1.png', size: [600, 352], alt: "An imported picture of an owl, upright beside the character's head." },
  }, {
    title: "Reset brings back the guide's sizes",
    text: 'Changed a gear or a link in Foundry? Reset brings back the sizes your guide started with, and Design shows the same sizes.',
    destination: 'stage.foundry',
    image: { path: 'release-notes/guide-sizes-v1.png', size: [1000, 128], alt: 'The bar at the bottom of the Foundry view: Paused, Play, Reset, and the slider at 0%.' },
  }],
}, {
  id: 'lesson-start-v1',
  version: '0.0.22',
  highlights: [{
    title: 'Start the lesson or recover your work',
    text: 'A lesson link now shows work this browser still holds. Start the guide, or recover your backup. Starting saves the backup as a file.',
    destination: 'project.recoverAutosave',
    image: { path: 'release-notes/lesson-start-v1.png', size: [838, 238], alt: 'Two choices: Start Spin gears, and Recover browser backup, Waving arm, Dec 25, 5:56 AM.' },
  }, {
    title: 'Photos keep only the picture',
    text: 'Import object leaves out where and when a photo was taken, and the camera. A photo named by its date is now called Photo.',
    image: { path: 'release-notes/photo-picture-only-v1.png', size: [1164, 304], alt: 'An imported picture of a kite beside its name, Photo, and the label Image object.' },
  }, {
    title: 'Look first, then answer',
    text: 'The Question in Foundry now says where to look, and its Hint no longer gives the answer.',
    destination: 'stage.foundry',
    image: { path: 'release-notes/question-look-v1.png', size: [610, 384], alt: 'Question card: Which gear turns the other way? Try: Add an idler gear. Look: where the teeth touch. Hint button.' },
  }],
}, {
  id: 'colorful-canvas-v1',
  version: '0.0.20',
  highlights: [{
    title: 'A colorful starter character',
    text: "New starters give each body part its own bright color, and Draw & paint changes any part's color.",
    destination: 'character.drawPaint',
    image: { path: 'release-notes/starter-colors-v1.png', size: [720, 1040], alt: 'The starter character with a red head, aqua body, orange arms, pink hands, green legs, and blue feet.' },
  }, {
    title: 'Bigger joints you can spot',
    text: 'Joints are now big yellow dots with a dark ring, so you can spot them on every body part.',
    image: { path: 'release-notes/bigger-joints-v1.png', size: [642, 344], alt: 'Yellow joint dots with dark rings at the neck, shoulders, chest, and elbows.' },
  }, {
    title: 'Paths you can see on any color',
    text: 'Motion paths now have a white band and a dark edge around the purple line, so they stand out on every part.',
    destination: 'path.draw',
    image: { path: 'release-notes/cased-path-v1.png', size: [418, 564], alt: 'A purple motion path with a white band and a dark edge beside the raised orange arm and pink hand.' },
  }],
}, {
  id: 'motioncraft-v1',
  version: '0.0.19',
  highlights: [{
    title: 'MotionSmith is now MotionCraft',
    text: 'The app has a new name. Open Project still opens the .motionsmith files you saved before.',
    destination: 'project.open',
    image: { path: 'release-notes/motioncraft-name-v1.png', size: [454, 242], alt: 'The MotionCraft logo and name on the loading screen.' },
  }, {
    title: 'Sharper preview, with a Fast choice',
    text: 'Preview quality now starts on High. If the 3D preview stays slow, the bottom bar offers Use Fast or Keep High.',
    destination: 'options.preferences',
    image: { path: 'release-notes/slow-preview-notice-v1.png', size: [582, 70], alt: 'Bottom bar: Preview is slow, with Use Fast and Keep High buttons.' },
  }, {
    title: 'Simpler Options',
    text: 'Options now shows three short groups: Workspace, Saving, and Build. Motion, teacher, and diagnostic settings wait under Advanced.',
    destination: 'options.preferences',
    image: { path: 'release-notes/simpler-options-v1.png', size: [552, 456], alt: 'The Options list: Workspace, Saving, Build, and Advanced.' },
  }],
}, {
  id: 'classroom-motion-cues-v1',
  version: '0.0.17',
  highlights: [{
    title: 'Compare recommendation scores',
    text: 'Open ? beside Recommendation score to see how to compare motions without treating the number as a grade.',
    destination: 'stage.design',
    image: { path: 'release-notes/recommendation-score-v1.png', size: [394, 74], alt: 'Recommendation score 81 beside its question-mark help control.' },
  }, {
    title: 'Draw a motion path',
    text: 'In Draw mode, a cue reminds you to draw where the selected part should move.',
    destination: 'path.draw',
    image: { path: 'release-notes/path-drawing-cue-v1.png', size: [506, 260], alt: 'The Drawing control with the cue: Draw where the selected part should move, not the shape of the part.' },
  }, {
    title: 'Read the motion',
    text: 'Each recommended mechanism now names its input and output motion directly beneath its name.',
    destination: 'stage.design',
    image: { path: 'release-notes/recommendation-motion-v1.png', size: [486, 116], alt: 'Gear linkage recommendation with Two driven gears -> linked point moves beneath its name.' },
  }],
}, {
  id: 'paint-and-draw-v1',
  version: '0.0.16',
  highlights: [{
    title: 'Paint your character',
    text: 'Use Draw & paint to add faces and details that appear in Assembly and Download Build PDF.',
    destination: 'character.drawPaint',
    image: { path: 'release-notes/paint-character-v1.png', size: [269, 303], alt: 'A painted face with a red band, green center, dark eyes and smile, and one attachment hole.' },
  }, {
    title: 'Draw your own prop',
    text: 'Choose Draw object, paint a prop, and use Change shape to edit its cut outline.',
    destination: 'character.drawObject',
    image: { path: 'release-notes/draw-object-v1.png', size: [278, 325], alt: 'A blue rocket with a yellow window, red stripe, and a custom physical outline.' },
  }],
}, {
  id: 'release-history-v1',
  version: '0.0.15',
  highlights: [{
    title: 'Earlier updates',
    text: "Open What's new any time to read earlier updates.",
  }],
}, {
  id: 'classroom-return-v1',
  version: '0.0.15',
  highlights: [{
    title: 'Open your project',
    text: 'Choose your saved .motionsmith file for the next class.',
    destination: 'project.open',
  }, {
    title: 'Your working view',
    text: 'See your character, paths, and mechanism together in Project.',
    destination: 'stage.project',
    image: {
      path: 'release-notes/project-working-view-v1.png', size: [624, 600],
      alt: 'Project view showing the character, its motion path, and the mechanism together.',
    },
  }, {
    title: 'Two paths',
    text: 'Use Add path to choose another body part, then play both paths.',
    destination: 'path.addMotion',
  }],
}, {
  id: 'student-support-v1',
  version: '0.0.15',
  highlights: [{
    title: 'Find a feature',
    text: 'Search in your own words and jump to the control you need.',
    destination: 'path.target',
    image: {
      path: 'release-notes/find-feature-v1.png', size: [672, 373],
      alt: 'Find a feature showing motion controls for another arm.',
    },
  }, {
    title: 'Share a problem or idea',
    text: 'Write feedback here and preview a screenshot before sending.',
    destination: 'help.feedback',
  }],
}];

/** All bundled stable releases available in this build, newest first. */
export const releaseNotesForVersion = (
  version: string,
  entries: readonly ReleaseNote[] = RELEASE_NOTES,
): readonly ReleaseNote[] => releasesUpTo(version, entries);

export const releaseNoteForVersion = (
  version: string,
  entries: readonly ReleaseNote[] = RELEASE_NOTES,
) => releaseNotesForVersion(version, entries)[0];

export const releaseImageUrl = (path: string, base: string) => `${base}${path}`;
