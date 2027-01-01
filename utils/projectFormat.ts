/** The versions of a stored project. They have a file of their own because the build says them, too (`release` in vite.config.ts). */
export const APP_STATE_VERSION = 2 as const;
/**
 * Portable files of projects built with an outside kit. Apps from before kits
 * refuse them ("newer MotionCraft version") instead of opening the project and
 * printing the MotionCraft kit for it; every other project stays version 2.
 */
export const KIT_PROJECT_SCHEMA_VERSION = 3 as const;
/**
 * Projects that an app up to 0.0.26 would build with another motion and save like that, with a kit or without: a gear linkage
 * whose two links have different lengths, an object that a mechanism holds with two fasteners, or a part in a hole that is no
 * joint and not that of the first part.
 */
export const BUILD_FIELDS_PROJECT_VERSION = 4 as const;
/** Projects with a part in a hole of a four-bar's output link, where an app up to 0.0.36 has no output. */
export const TURNED_PART_PROJECT_VERSION = 5 as const;
/** The newest project that this app opens. */
export const NEWEST_PROJECT_VERSION = TURNED_PART_PROJECT_VERSION;
