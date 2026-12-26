// Same-origin requests to the class space Worker (docs/class-space.md). The
// browser sends the HttpOnly session cookies itself; every call carries the
// CSRF header. Only a class space build loads this module.
import {
  CLASS_API_HEADER, type ClassErrorBody, type ClassErrorCode, type CommitResponse, type ConflictBody, type JoinRequest,
  type JoinResponse, type LeaseResponse, type MissingAssetsResponse, type ProjectListResponse, type ProjectReadResponse, type ProjectResponse,
  type SessionResponse, type ShareCreateResponse, type ShareInfo, type VersionCommitMeta, type VersionResponse, type DeviceKind,
} from '../../shared/classProtocol';

/** `offline` means the request never reached the Worker. */
export class ClassApiError extends Error {
  constructor(readonly status: number, readonly code: ClassErrorCode | 'offline', message: string, readonly body?: unknown) {
    super(message);
  }
}

export type ClassFetch = (url: string, init: RequestInit) => Promise<Response>;
export type CommitResult =
  | { saved: CommitResponse }
  | { conflict: ConflictBody & { missing?: string[] } };

/** Requests with the CSRF header, and readers that turn error bodies into ClassApiError; shared with the teacher page. */
export const createClassRequest = (base: string, fetcher: ClassFetch = (url, init) => fetch(url, init)) => {
  const call = async (method: string, path: string, options: { json?: unknown; body?: BodyInit; text?: string; keepalive?: boolean } = {}) => {
    const headers: Record<string, string> = { [CLASS_API_HEADER]: '1' };
    let body = options.body;
    if (options.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.json);
    } else if (options.text !== undefined) {
      headers['Content-Type'] = 'text/plain; charset=utf-8';
      body = options.text;
    }
    try {
      return await fetcher(`${base}${path}`, { method, headers, body, credentials: 'same-origin', cache: 'no-store', keepalive: options.keepalive });
    } catch {
      throw new ClassApiError(0, 'offline', 'No connection.');
    }
  };
  const failure = async (response: Response) => {
    const data = await response.json().catch(() => null) as ClassErrorBody | null;
    const code = data?.error?.code ?? (response.status >= 500 || response.status === 429 ? 'unavailable' : 'bad_request');
    return new ClassApiError(response.status, code, data?.error?.message ?? 'The class space is not answering.', data);
  };
  const json = async <T>(response: Response): Promise<T> => {
    if (!response.ok) throw await failure(response);
    return await response.json() as T;
  };
  const bytes = async (response: Response) => {
    if (!response.ok) throw await failure(response);
    return new Uint8Array(await response.arrayBuffer());
  };
  const text = async (response: Response) => {
    if (!response.ok) throw await failure(response);
    return response.text();
  };
  return { call, failure, json, bytes, text };
};

export const createClassApi = (base: string, fetcher?: ClassFetch) => {
  const { call, json, bytes, text } = createClassRequest(base, fetcher);
  const project = (id: string) => `projects/${encodeURIComponent(id)}`;

  return {
    session: async () => json<SessionResponse>(await call('GET', 'session')),
    join: async (request: JoinRequest) => json<JoinResponse>(await call('POST', 'join', { json: request })),
    leave: async () => { await json(await call('POST', 'leave', { json: {} })); },
    projects: async () => json<ProjectListResponse>(await call('GET', 'projects')),
    /** `seen` starts a guide: the project another device of the group just started comes back instead of a second one. */
    createProject: async (name: string, seen?: string[]) => json<ProjectResponse>(await call('POST', 'projects', { json: { name, seen } })),
    project: async (id: string) => json<ProjectReadResponse>(await call('GET', project(id))),
    missingAssets: async (id: string, ids: string[]) =>
      ids.length ? json<MissingAssetsResponse>(await call('POST', `${project(id)}/assets/missing`, { json: { ids } })) : { missing: [] },
    putAsset: async (id: string, sha256: string, dataUrl: string) => {
      await json(await call('PUT', `${project(id)}/assets/${sha256}`, { text: dataUrl }));
    },
    asset: async (id: string, sha256: string) => text(await call('GET', `${project(id)}/assets/${sha256}`)),
    /** 201 saves; 409 returns the conflict body (an older head, or images the Worker still needs). */
    commit: async (id: string, meta: VersionCommitMeta, gz: Uint8Array<ArrayBuffer>, keepalive = false): Promise<CommitResult> => {
      const form = new FormData();
      form.set('meta', JSON.stringify(meta));
      form.set('snapshot', new Blob([gz], { type: 'application/gzip' }), 'snapshot.json.gz');
      const response = await call('POST', `${project(id)}/versions`, { body: form, keepalive });
      if (response.status === 409) return { conflict: await response.json() as ConflictBody & { missing?: string[] } };
      return { saved: await json<CommitResponse>(response) };
    },
    version: async (id: string, versionId: string) => json<VersionResponse>(await call('GET', `${project(id)}/versions/${versionId}`)),
    snapshot: async (id: string, versionId: string) => bytes(await call('GET', `${project(id)}/versions/${versionId}/snapshot`)),
    lease: async (id: string, deviceId: string, deviceKind: DeviceKind, force: boolean) =>
      json<LeaseResponse>(await call('POST', `${project(id)}/lease`, { json: { deviceId, deviceKind, force } })),
    releaseLease: async (id: string, deviceId: string, keepalive = false) => {
      await json(await call('DELETE', `${project(id)}/lease`, { json: { deviceId }, keepalive }));
    },
    share: async (id: string, versionId: string) => json<ShareCreateResponse>(await call('POST', `${project(id)}/shares`, { json: { versionId } })),
    shareInfo: async (token: string) => json<ShareInfo>(await call('GET', `shares/${token}`)),
    shareSnapshot: async (token: string) => bytes(await call('GET', `shares/${token}/snapshot`)),
    shareAsset: async (token: string, sha256: string) => text(await call('GET', `shares/${token}/assets/${sha256}`)),
  };
};

export type ClassApi = ReturnType<typeof createClassApi>;
