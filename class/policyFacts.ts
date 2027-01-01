// What the teacher terms, the privacy notice, and the page for schools share: who
// runs MotionCraft, where questions go, and the protocol's times in words.
import { CLASS_LIFETIME_MONTHS, CLASS_TIMES } from '../shared/classProtocol';
import { GALLERY_MONTHS } from '../shared/galleryProtocol';
import { LIVE_TIMES } from '../shared/liveProtocol';

/** Who makes and runs MotionCraft and its class space, and decides what the class space keeps. */
export const POLICY_OPERATOR = 'Alan Synn';
/** A fact about the person. No page says that the institute runs MotionCraft or stands behind it. */
export const POLICY_OPERATOR_ROLE = 'a researcher at the Georgia Institute of Technology';
/** Where questions about these pages go; the issues are public. */
export const POLICY_QUESTIONS_URL = 'https://github.com/AlanSynn/ms/issues';
/** The private address for requests that should not go to the public issues. */
export const POLICY_CONTACT_EMAIL = 'hello@motioncraft.org';

export const privateRequest = `<a href="mailto:${POLICY_CONTACT_EMAIL}">${POLICY_CONTACT_EMAIL}</a>`;
export const publicQuestions = `<a href="${POLICY_QUESTIONS_URL}" rel="noopener">MotionCraft issues on GitHub</a>. Issues are public, so leave out personal details.`;

export const days = (ms: number) => `${ms / 86_400_000} days`;
export const hours = (ms: number) => `${ms / 3_600_000} hours`;
export const retention = `${days(CLASS_TIMES.archiveGraceMs)} after it is archived, or ${CLASS_LIFETIME_MONTHS} months after it was made, whichever comes first`;

/** Pictures from files (docs/class-space.md, Privacy). */
export const photoFacts = 'MotionCraft no longer puts pictures from files into a project. A project from MotionCraft 0.0.33 or earlier can still hold one, such as a photo of a person. If it is from 0.0.21 or earlier, the picture can also say where and when it was taken. Deleting the project removes it.';
/** A work of the gallery, as utils/galleryCopy.ts and the Worker make it. */
export const workFacts = 'Its title is made of words from two lists, so nobody can type one, and the copy leaves out every name and text that somebody typed in the project. What is painted on the pieces is part of the work, so MotionCraft asks students to leave out names.';
export const galleryKept = `${GALLERY_MONTHS} months after it was put in`;
/** How long a room outlives the last computer in it. */
export const roomKept = hours(LIVE_TIMES.keepMs);
/** What a parent, a student or anybody else does about a work. */
export const takeDownFacts = 'The computer that put a work in can take it down: open the project there, and choose Put in the gallery and then Take it down. So can the group, and the teacher of its class on the Class space page. Anyone else, such as a parent, opens the work and presses Report. That hides it at once';

/** Where D1 and R2 were created (docs/class-space.md, Operations). */
export const storagePlace = 'eastern North America. Cloudflare treats that place as a preference, not a guarantee';
