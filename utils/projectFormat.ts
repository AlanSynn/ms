/** The versions of a stored project. They have a file of their own because the build says them, too (`release` in vite.config.ts). */
export const APP_STATE_VERSION = 2 as const;
/**
 * Portable files of projects built with an outside kit. Apps from before kits
 * refuse them ("newer MotionCraft version") instead of opening the project and
 * printing the MotionCraft kit for it; every other project stays version 2.
 */
export const KIT_PROJECT_SCHEMA_VERSION = 3 as const;
/**
 * Projects with a gear linkage whose two links have different lengths, with a kit or without. An app from before them would
 * make both as long as the drive link, which is another motion, and save it like that.
 */
export const BUILD_FIELDS_PROJECT_VERSION = 4 as const;
/** The newest project that this app opens. */
export const NEWEST_PROJECT_VERSION = BUILD_FIELDS_PROJECT_VERSION;
