import { doubtSite, NO_CONNECTION, siteAnswers } from "./siteAnswers";

/**
 * Code files that load when they are first needed. A browser remembers a code file that did not arrive
 * and refuses it until the page reloads, also once the connection is back (Chromium and WebKit). So a
 * file is asked for only while the site answers, and once it is here nobody asks for it again.
 */

/** Gets a file, or says that there is no connection. `within`: how old, in ms, the site's last answer may be. */
export type CodeFile<T> = (within?: number) => Promise<T>;

export const onDemand = <T>(load: () => Promise<T>): CodeFile<T> => {
  let file: Promise<T> | undefined;
  return (within) => file ??= siteAnswers(within).then((answers) => {
    if (!answers) throw new Error(NO_CONNECTION);
    return load();
  }).catch((error) => { file = undefined; doubtSite(); throw error; });
};

/** Everything that loads ahead and has not been asked for yet. A file inside a file joins when that one arrives. */
const waiting = new Set<CodeFile<unknown>>();
export const loadAhead = (file: CodeFile<unknown>) => { waiting.add(file); };
export const somethingWaits = () => waiting.size > 0;
export const takeWaiting = () => {
  const [file] = waiting;
  if (file) waiting.delete(file);
  return file;
};

/** Also loads ahead: while the student works, after the next step (`components/classroomStageModules.tsx`). */
export const ahead = <T>(load: () => Promise<T>): CodeFile<T> => {
  const file = onDemand(load);
  loadAhead(file);
  return file;
};
