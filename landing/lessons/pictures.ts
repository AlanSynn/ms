// The pictures of the app on the printed pages. scripts/capture-landing-images.ts takes them, puts the numbers in at the
// places that it finds in the app, and makes them gray.
import type { LandingImage } from '../content';

export const LESSON_PICTURES = {
  gears: {
    file: 'lesson-gears.webp', width: 1002, height: 676,
    alt: 'Foundry with two gears of 24 teeth. The numbers show the gear sizes, the M on the drive gear, the dot on the output gear, and the slider at the bottom.',
  },
  wave: {
    file: 'lesson-wave.webp', width: 1002, height: 676,
    alt: 'Foundry with the four-bar linkage of the waving arm from the front. The numbers show the input link, joint C, the slider at the bottom, and Link holes.',
  },
  idler: {
    file: 'lesson-idler.webp', width: 1002, height: 676,
    alt: 'Foundry with the gear linkage from the front: a row of four gears and two links. The numbers show the M on the drive gear, the point where the two links meet, and the buttons + idler and − idler.',
  },
} satisfies Record<string, LandingImage>;
