// The main-thread side of workers/classSpaceWorker.ts. The worker starts on the
// first class save or open and stops after a quiet minute.
import type { ProjectState } from '../../types';
import { ClassApiError } from './classApi';
import type { EncodedClassVersion } from './classSyncModel';

export type ClassWorkerRequest =
  | { id: number; type: 'encode'; source: ProjectState | string }
  | { id: number; type: 'decode'; gz: Uint8Array<ArrayBuffer>; snapshotId: string; assets: Record<string, string> };
export type ClassWorkerResponse =
  | { id: number; result: EncodedClassVersion | ProjectState; error?: undefined }
  | { id: number; error: string; result?: undefined };

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };
type Outgoing =
  | { type: 'encode'; source: ProjectState | string }
  | { type: 'decode'; gz: Uint8Array<ArrayBuffer>; snapshotId: string; assets: Record<string, string> };

export const createClassWorkerClient = () => {
  let worker: Worker | undefined;
  let sequence = 0;
  let idle: ReturnType<typeof setTimeout> | undefined;
  const pending = new Map<number, Pending>();
  const stop = () => { worker?.terminate(); worker = undefined; };
  const failAll = (error: Error) => {
    for (const job of pending.values()) job.reject(error);
    pending.clear();
    stop();
  };
  const request = (job: Outgoing) => new Promise<unknown>((resolve, reject) => {
    clearTimeout(idle);
    if (!worker) {
      worker = new Worker(new URL('../../workers/classSpaceWorker.ts', import.meta.url), { type: 'module', name: 'motioncraft-class-space' });
      worker.onmessage = ({ data }: MessageEvent<ClassWorkerResponse>) => {
        const waiting = pending.get(data.id);
        if (!waiting) return;
        pending.delete(data.id);
        if (data.error !== undefined) waiting.reject(new Error(data.error));
        else waiting.resolve(data.result);
        if (!pending.size) idle = setTimeout(stop, 60_000);
      };
      // Without words its file did not come, and it is tried again as every save without a connection.
      worker.onerror = event => failAll(event.message ? new Error(event.message) : new ClassApiError(0, 'offline', 'No connection.'));
    }
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...job, id } as ClassWorkerRequest);
  });
  return {
    encode: (source: ProjectState | string) => request({ type: 'encode', source }) as Promise<EncodedClassVersion>,
    decode: (gz: Uint8Array<ArrayBuffer>, snapshotId: string, assets: Record<string, string>) =>
      request({ type: 'decode', gz, snapshotId, assets }) as Promise<ProjectState>,
    dispose: () => { clearTimeout(idle); failAll(new Error('The class space closed.')); },
  };
};
