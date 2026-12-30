// The pictures of the app on the printed pages. scripts/capture-landing-images.ts takes them, puts the numbers in at the
// places that it finds in the app, and makes them gray.
import type { LandingImage } from '../content';

export const LESSON_PICTURES = {
  gears: {
    file: 'lesson-gears.webp', width: 956, height: 668,
    alt: 'Foundry with two gears of 24 teeth. The numbers show the gear sizes, the M on the drive gear, the dot on the output gear, and the slider beside Play.',
  },
  wave: {
    file: 'lesson-wave.webp', width: 956, height: 668,
    alt: 'Foundry with the four-bar linkage of the waving arm from the front. The numbers show the input link, joint C, the slider beside Play, and Link holes.',
  },
} satisfies Record<string, LandingImage>;
