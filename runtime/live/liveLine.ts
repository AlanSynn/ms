import { LIVE_CLOSED, LIVE_PING, LIVE_PONG, LIVE_TIMES, type FromRoom, type ToRoom } from '../../shared/liveProtocol';

export type Timers = { set: (callback: () => void, ms: number) => unknown; clear: (handle: unknown) => void };
/** The part of a WebSocket that a line uses. */
export type Socket = {
  readyState: number;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  send: (text: string) => void;
  close: (code?: number) => void;
};
export type LineDeps = {
  open: (url: string) => Socket;
  /** The same line over plain requests (plainLine.ts), for a network that lets no WebSocket through. */
  openPlain: (url: string) => Socket;
  timers: Timers;
  random: () => number;
};

const OPEN = 1;
/** A school's proxy can hold a connection open that nothing comes through. */
const ANSWER_MS = 10_000;
/**
 * A WebSocket that is silent this long at its start does not come through: the room sends the project at once. Where the network
 * is only slow, plain requests work as well.
 */
const START_MS = 2_500;
/** One that ends before it said this often that it is there was cut. Twice in a row, and this network cuts all of them. */
const STEADY_BEATS = 3;
const RETRY_MS = [500, 1_000, 2_000, 5_000, 10_000, 20_000, 30_000];
const FINAL = new Set<number>(Object.values(LIVE_CLOSED).filter(code => code !== LIVE_CLOSED.tooMany));

/**
 * A line to a room that comes back by itself: after a lost connection, a new release of the Worker, and a computer that slept.
 * It says that it is there every 20 seconds, which does not wake the room, and a line without an answer is dead. `url` is asked
 * for each try, because a computer that was in before says so. Where no WebSocket comes through it goes over plain requests, and
 * `way` remembers that for the other lines of this visit.
 */
export const createLiveLine = ({ url, way, heard, lost, ended }: {
  url: () => string;
  way: { plain: boolean };
  heard: (message: FromRoom) => void;
  /** The connection is gone, or the room asked to wait (`tooMany`). The line goes on trying. */
  lost: (code?: number) => void;
  /** The room closed the line and says why (LIVE_CLOSED). It does not try again. */
  ended: (code: number) => void;
}, { open, openPlain, timers, random }: LineDeps) => {
  let socket: Socket | undefined;
  let plain = false;
  let beats = 0;
  let cuts = 0;
  let tries = 0;
  let retry: unknown;
  let ping: unknown;
  let answer: unknown;
  let done = false;
  let asked: ((there: boolean) => void)[] = [];
  const tell = (there: boolean) => { const all = asked; asked = []; all.forEach(resolve => resolve(there)); };

  const clear = () => {
    [retry, ping, answer].forEach(handle => { if (handle !== undefined) timers.clear(handle); });
    retry = ping = answer = undefined;
  };
  const drop = () => {
    clear();
    tell(false);
    if (!socket) return;
    const old = socket;
    socket = undefined;
    old.onmessage = old.onclose = null;
    try { old.close(); } catch { /* It never opened. */ }
  };
  const again = (code?: number) => {
    const silent = ping === undefined;
    if (!silent) cuts = beats < STEADY_BEATS ? cuts + 1 : 0;
    drop();
    if (done) return;
    if (!plain && code !== LIVE_CLOSED.tooMany && (silent || cuts > 1)) { connect(true); return; }
    // Everybody in a school loses the connection at once and must not come back at once.
    const wait = code === LIVE_CLOSED.tooMany ? 30_000 : RETRY_MS[Math.min(tries, RETRY_MS.length - 1)];
    tries += 1;
    retry = timers.set(() => connect(), wait * (0.5 + random()));
    lost(code);
  };
  const waitForAnswer = (ms = ANSWER_MS) => { answer ??= timers.set(() => { answer = undefined; again(); }, ms); };
  const beat = (ms?: number) => {
    beats += 1;
    ping = timers.set(() => beat(), LIVE_TIMES.pingMs);
    if (socket?.readyState !== OPEN) return;
    try { socket.send(LIVE_PING); } catch { /* It is closing, and nothing answers. */ }
    waitForAnswer(ms);
  };
  function connect(asPlain = way.plain) {
    drop();
    plain = asPlain;
    beats = 0;
    const own = (plain ? openPlain : open)(url());
    socket = own;
    waitForAnswer(plain ? ANSWER_MS : START_MS);
    own.onclose = ({ code }) => {
      if (socket !== own) return;
      if (!FINAL.has(code)) { again(code); return; }
      way.plain = plain;
      done = true;
      drop();
      ended(code);
    };
    own.onmessage = ({ data }) => {
      if (socket !== own) return;
      if (answer !== undefined) { timers.clear(answer); answer = undefined; }
      if (ping === undefined) { way.plain = plain; tries = 0; ping = timers.set(() => beat(), LIVE_TIMES.pingMs); }
      if (data === LIVE_PONG) tell(true);
      else heard(JSON.parse(String(data)) as FromRoom);
    };
  }
  connect();
  return {
    /** Whether it went out. What did not is sent again once the line is back. */
    send: (message: ToRoom) => {
      if (socket?.readyState !== OPEN || ping === undefined) return false;
      socket.send(JSON.stringify(message));
      return true;
    },
    /** The computer woke up, or the browser has a network again: ask at once. */
    wake: () => {
      if (done) return;
      tries = 0;
      if (!socket || retry !== undefined) connect();
      else if (ping !== undefined) { timers.clear(ping); beat(3_000); }
    },
    /** Whether the room answers now. After a computer slept, the line looks as before and nothing comes through. */
    sure: () => new Promise<boolean>(resolve => {
      if (socket?.readyState !== OPEN || ping === undefined) { resolve(false); return; }
      asked.push(resolve);
      timers.clear(ping);
      beat(3_000);
    }),
    /** The page goes away, or nobody has looked at it for long: plain requests would keep the room awake. `wake` brings it back. */
    rest: () => { if (plain) drop(); },
    close: () => { tell(false); done = true; const old = socket; clear(); socket = undefined; if (old) { old.onmessage = old.onclose = null; old.close(1000); } },
  };
};
export type LiveLine = ReturnType<typeof createLiveLine>;
