/**
 * Kit support (docs/kit-pilot.md) is on in every build unless it sets VITE_KIT_PILOT=0.
 * Vite replaces the define; scripts and unit tests have none and run with kits on.
 * Views test `__MOTIONCRAFT_KIT_PILOT__` itself, so a build with kits off drops them.
 */
export const KIT_PILOT_ENABLED: boolean = typeof __MOTIONCRAFT_KIT_PILOT__ === 'boolean' ? __MOTIONCRAFT_KIT_PILOT__ : true;
