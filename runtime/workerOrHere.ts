/**
 * A worker is a file the site hands out when it is first needed, so a lost connection or a new release
 * can keep it away. The app loads the same job ahead and does it here then: the page waits meanwhile,
 * but the student gets the result.
 */

import { helpOlderBrowser } from "./olderBrowsers";

/** Answers one request, in a worker or here. A job that reports progress posts more than once. */
export type Job<Request, Response> = (request: Request, post: (response: Response) => void) => void | Promise<void>;
type LoadJob<Request, Response> = () => Promise<Job<Request, Response>>;

/** What an app talks to: a worker, or this module in its place. */
export interface JobPort<Request, Response> {
  onmessage: ((event: MessageEvent<Response>) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  postMessage(request: Request): void;
  terminate(): void;
}

/** A job may need the project as it was when it started. Until then others' edits wait (runtime/live/liveHands.ts), but not forever. */
export const jobs = { until: 0 };

const JOB_DID_NOT_COME = "job did not come";

/** All a worker's file does: it takes the request first, then loads the job, so the file stays small. */
export const work = <Request, Response>(load: LoadJob<Request, Response>) => {
  const worker = globalThis as unknown as {
    onmessage: (event: MessageEvent<Request>) => void;
    postMessage(response: Response | typeof JOB_DID_NOT_COME): void;
  };
  worker.onmessage = async ({ data }) => {
    const job = await helpOlderBrowser().then(load).catch(() => undefined);
    if (job) await job(data, (response) => worker.postMessage(response));
    else worker.postMessage(JOB_DID_NOT_COME);
  };
};

/** The worker, or the same job here when its file, or the job's, does not come. */
export const workerOrHere = <Request, Response>(worker: Worker, load: LoadJob<Request, Response>): JobPort<Request, Response> => {
  /** Requests the worker has not begun to answer. Its first answer shows that it runs, and empties this for good. */
  let unanswered: Request[] | undefined = [];
  let here = false;
  const doHere = async (request: Request) => {
    try {
      // A copy, as a worker gets. Answers arrive later than the call, as a worker's do.
      await (await load())(structuredClone(request), (data) => queueMicrotask(() => answered({ data } as MessageEvent<Response>)));
    } catch {
      port.onerror?.({} as ErrorEvent); // No reason, as from a worker whose file did not come.
    }
  };
  const moveHere = () => {
    worker.terminate();
    here = true;
    const requests = unanswered ?? [];
    unanswered = undefined;
    for (const request of requests) void doHere(request);
  };
  const answered = (event: MessageEvent<Response>) => { jobs.until = 0; port.onmessage?.(event); };
  const port: JobPort<Request, Response> = {
    onmessage: null,
    onmessageerror: null,
    onerror: null,
    postMessage: (request) => {
      jobs.until = Date.now() + 4e3;
      if (here) return void doHere(request);
      worker.postMessage(request);
      unanswered?.push(request);
    },
    terminate: () => worker.terminate(),
  };
  worker.onmessage = (event: MessageEvent<Response | typeof JOB_DID_NOT_COME>) => {
    if (event.data === JOB_DID_NOT_COME) return moveHere();
    unanswered = undefined;
    answered(event as MessageEvent<Response>);
  };
  worker.onmessageerror = (event) => port.onmessageerror?.(event);
  worker.onerror = (event) => {
    if (event.message || !unanswered) port.onerror?.(event);
    else moveHere();
  };
  return port;
};
