// What the teacher terms, the privacy notice, and the page for schools share: who
// runs MotionCraft, where questions go, and the protocol's times in words.
import { CLASS_LIFETIME_MONTHS, CLASS_TIMES } from '../shared/classProtocol';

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

/** What an imported photo leaves behind (runtime/import/importedPicture.ts, importedObjectName). */
export const photoFacts = 'When a photo is imported, MotionCraft keeps only the picture and names it after the file, or Photo when the file name holds a date. Everything else in the file, such as where and when the photo was taken and the camera, is removed on the device before the project is saved. MotionCraft 0.0.21 and earlier kept the whole file, and a project saved then still holds it. To leave it out, import the photo into a new project and delete the old one.';
/** Where D1 and R2 were created (docs/class-space.md, Operations). */
export const storagePlace = 'eastern North America. Cloudflare treats that place as a preference, not a guarantee';
