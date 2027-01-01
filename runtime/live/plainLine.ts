// A line to a room for a network that lets no WebSocket through, with the shape of one (docs/class-space.md, "Working
// together"). One request waits for news, and another one says something. Each names how many messages arrived before, so one
// that the network cut can be sent again.
import { CLASS_API_HEADER } from '../../shared/classProtocol';
import type { PlainAnswer, PlainRequest } from '../../shared/liveProtocol';
import type { Socket, Timers } from './liveLine';

export type PlainDeps = {
  request: (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;
  timers: Timers;
};
/** Others' edits come into the app at most this often anyway (TAKE_MS in liveSession.ts). */
const REST_MS = 100;
const AGAIN_MS = 500;
/** What is as short as this still goes out while the page closes. A browser allows 64 KiB. */
const LAST_LENGTH = 16_000;
const LOST: PlainAnswer = { messages: [], closed: 1006 };
const CONNECTING = 0, OPEN = 1, CLOSED = 3;

export const openPlainLine = (url: string, { request, timers }: PlainDeps): Socket => {
  const room = url.split('?')[0];
  const waiting: string[] = [];
  const news = new AbortController();
  let line = '', got = 0, said = 0, saying = false;
  const pause = (ms: number) => new Promise<void>(resolve => { timers.set(resolve, ms); });

  const ask = async (to: string, body: string, init: RequestInit = { signal: news.signal }) => {
    const answer = await request(to, { method: 'POST', headers: { [CLASS_API_HEADER]: '1', 'Content-Type': 'application/json' }, body, ...init });
    if (!answer.ok) throw new Error(`The room answers ${answer.status}`);
    return await answer.json() as PlainAnswer;
  };
  const end = (code: number) => {
    if (socket.readyState === CLOSED) return;
    socket.readyState = CLOSED;
    socket.onclose?.({ code });
  };
  const take = ({ messages, closed }: PlainAnswer) => {
    for (const data of messages) {
      if (socket.readyState === CLOSED) return;
      got += 1;
      socket.onmessage?.({ data });
    }
    if (closed !== undefined) end(closed);
  };
  const tell = (bye?: boolean) => {
    const body = JSON.stringify({ line, said, messages: waiting, bye } satisfies PlainRequest);
    const once = () => ask(room, body, { keepalive: body.length < LAST_LENGTH });
    return once().catch(() => pause(AGAIN_MS).then(once)).catch(() => LOST);
  };
  const say = async () => {
    if (saying || !waiting.length || socket.readyState !== OPEN) return;
    saying = true;
    const count = waiting.length;
    const answer = await tell();
    waiting.splice(0, count);
    said += count;
    saying = false;
    take(answer);
    void say();
  };
  const socket: Socket = {
    readyState: CONNECTING, onmessage: null, onclose: null,
    // What is said in one go is one request.
    send: text => { waiting.push(text); void Promise.resolve().then(say); },
    close: () => {
      if (socket.readyState === OPEN) void tell(true);
      socket.readyState = CLOSED;
      news.abort();
    },
  };
  void (async () => {
    const joined = await ask(url, '').catch(() => LOST);
    if (socket.readyState === CONNECTING && joined.line) {
      line = joined.line;
      socket.readyState = OPEN;
    }
    take(joined);
    while (socket.readyState === OPEN) {
      await pause(REST_MS);
      // A proxy may cut it, and the next one asks for the same. Whether the line is dead shows when this computer says something.
      const answer = await ask(room, JSON.stringify({ line, got } satisfies PlainRequest)).catch(() => undefined);
      if (answer) take(answer);
      else await pause(AGAIN_MS);
    }
  })();
  return socket;
};
