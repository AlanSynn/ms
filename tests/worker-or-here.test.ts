// A worker's file, or its job's, may not come: no connection, or a new release replaced it. The app
// then does the same job itself (runtime/workerOrHere.ts).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { onDemand } from '../runtime/onDemand';
import { work, workerOrHere, type Job } from '../runtime/workerOrHere';

type Request = { id: number; numbers: number[] };
type Response = { id: number; sum: number } | { id: number; progress: number };
const sum: Job<Request, Response> = ({ id, numbers }, post) => {
  post({ id, progress: 50 });
  numbers.push(100); // A job may change its own copy.
  post({ id, sum: numbers.slice(0, -1).reduce((total, value) => total + value, 0) });
};

class FakeWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  asked: unknown[] = [];
  terminated = 0;
  postMessage(request: unknown) { this.asked.push(request); }
  terminate() { this.terminated += 1; }
  says(data: unknown) { this.onmessage?.({ data } as MessageEvent); }
}
const settled = () => new Promise(resolve => setTimeout(resolve, 0));
const open = (load = async (): Promise<Job<Request, Response>> => sum) => {
  const worker = new FakeWorker();
  const port = workerOrHere<Request, Response>(worker as unknown as Worker, load);
  const heard: Response[] = [], stopped: Array<string | undefined> = [];
  port.onmessage = ({ data }) => { heard.push(data); };
  port.onerror = ({ message }) => { stopped.push(message); };
  return { worker, port, heard, stopped };
};

{
  const { worker, port, heard, stopped } = open(async () => assert.fail('a worker that runs does its own job'));
  port.postMessage({ id: 1, numbers: [1, 2] });
  worker.says({ id: 1, sum: 3 });
  assert.deepEqual(heard, [{ id: 1, sum: 3 }]);
  worker.onerror?.({} as ErrorEvent);
  worker.onerror?.({ message: 'Out of memory' } as ErrorEvent);
  await settled();
  assert.deepEqual(stopped, [undefined, 'Out of memory'], 'a worker that ran and then stopped is not started over here');
}

for (const [how, lose] of [
  ['the worker', (worker: FakeWorker) => worker.onerror?.({} as ErrorEvent)],
  ['its job', (worker: FakeWorker) => {
    // The worker's own file came and answers with what `work` says when the job's file does not.
    const scope = globalThis as unknown as { onmessage: ((event: MessageEvent) => void) | null; postMessage(data: unknown): void };
    const { onmessage, postMessage } = scope;
    scope.postMessage = data => worker.says(data);
    work<Request, Response>(async () => { throw new TypeError('Failed to fetch dynamically imported module'); });
    scope.onmessage?.({ data: worker.asked[0] } as MessageEvent);
    return settled().then(() => Object.assign(scope, { onmessage, postMessage }));
  }],
] as const) {
  const { worker, port, heard, stopped } = open();
  const mine = { id: 1, numbers: [1, 2] };
  port.postMessage(mine);
  port.postMessage({ id: 2, numbers: [5] });
  const losing = lose(worker);
  assert.deepEqual(heard, [], 'answers never arrive inside the call that asks');
  await losing;
  await settled();
  port.postMessage({ id: 3, numbers: [7] });
  await settled();
  assert.deepEqual(heard.filter(answer => 'sum' in answer), [{ id: 1, sum: 3 }, { id: 2, sum: 5 }, { id: 3, sum: 7 }], `everything asked is done here when ${how} does not come`);
  assert.equal(heard.length, 6, 'progress arrives, too');
  assert.deepEqual(mine.numbers, [1, 2], 'the job here works on a copy, as in a worker');
  assert.deepEqual(stopped, []);
  assert.equal(worker.terminated, 1);
  port.onmessage = null;
  port.postMessage({ id: 4, numbers: [] });
  await settled();
  assert.equal(heard.length, 6, 'a released client hears nothing');
}

{
  const { worker, port, stopped } = open(async () => { throw new Error('No connection. Try again.'); });
  port.postMessage({ id: 1, numbers: [] });
  worker.onerror?.({} as ErrorEvent);
  await settled();
  assert.deepEqual(stopped, [undefined], 'without the job here either, it stops without a reason, so the client asks the site');
}

{
  let loads = 0;
  const file = onDemand(async () => { loads += 1; if (loads === 1) throw new TypeError('gone'); return 'here'; });
  await assert.rejects(file(), /gone/);
  assert.deepEqual(await Promise.all([file(), file()]), ['here', 'here'], 'a file that did not come is asked for again');
  assert.equal(await file(), 'here');
  assert.equal(loads, 2, 'and one that came is not');
}
// The rule in ARCHITECTURE.md: what the app loads later, or hands to a worker, has a way on without it.
{
  const files = ['components', 'hooks', 'runtime', 'utils'].flatMap(root => (readdirSync(root, { recursive: true }) as string[])
    .filter(name => /\.tsx?$/.test(name)).map(name => [`${root}/${name}`, readFileSync(`${root}/${name}`, 'utf8')] as const));
  const without = (starts: RegExp, way: RegExp) => files.flatMap(([file, source]) => source.split('\n')
    .flatMap((line, index, lines) => starts.test(line) && !way.test(lines.slice(Math.max(0, index - 1), index + 1).join('\n')) ? [file] : []));
  assert.deepEqual([...new Set(without(/(?<!typeof )(?<![\w.])import\((?!'[^']+'\)\.\w+[ ,)|;])/, /\b(?:part|ahead|onDemand)\(/))].sort(), [
    'components/classSpace/ClassSpaceSlot.tsx', // Asked for once, while the app starts.
    'components/stages/options/BuildWithField.tsx', // Its own Retry, with a fresh address.
    'runtime/olderBrowsers.ts', // Before the app and before a worker's job, which both say when it does not come.
    'utils/fabricationBuildPacketPdf.ts', 'utils/paintedPartsPdf.ts', // The PDF library: here already (blueprintPackageWorkerClient.ts).
    'utils/physicsKernel.ts', // Push, through onDemand in ThreeFoundryPreview.tsx.
  ], 'a code file loads through part, ahead, or onDemand, so a lost connection is never remembered as a broken app');
  assert.deepEqual([...new Set(without(/new Worker\(/, /workerOrHere\(/))].sort(), [
    'runtime/classSpace/classSpaceWorkerClient.ts', // Class saves need the connection themselves.
    'runtime/media/gifFrameSession.ts', // Trace has video and drawing without it.
    'runtime/persistence/autosaveTransaction.ts', // Prepares the backup here itself.
  ], 'a worker has the same job here (workerOrHere)');
}

console.log('a job is done in its worker, or here when the file does not come');
