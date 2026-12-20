/**
 * The kit pilot (docs/kit-pilot.md) is on only in builds with VITE_KIT_PILOT=1.
 * Vite replaces the define; scripts and unit tests have none and run with the pilot on.
 * Views test `__MOTIONCRAFT_KIT_PILOT__` itself, so a build without the pilot drops them.
 */
export const KIT_PILOT_ENABLED: boolean = typeof __MOTIONCRAFT_KIT_PILOT__ === 'boolean' ? __MOTIONCRAFT_KIT_PILOT__ : true;
