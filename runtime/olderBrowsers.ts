/** Before the app, and before a worker's job. AbortSignal.timeout is the newest call they make: a browser that has it has the others. */
export const helpOlderBrowser = async () => { if (!("timeout" in AbortSignal)) await import("./olderBrowserCalls"); };
