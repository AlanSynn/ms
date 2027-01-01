// What a computer and a room say to each other when several computers work in one project (docs/class-space.md,
// Working together). The room gives every edit its place in one order and does not read what is in it.
import { CLASS_CODE_ALPHABET } from './classProtocol';

const MIB = 1024 * 1024;
export const LIVE_LIMITS = Object.freeze({
  /** A whole project, with its pictures. The app says so before it sends a larger one. */
  roomBytes: 8 * MIB,
  /** One thing, such as a picture. */
  thingBytes: 4 * MIB,
  things: 4000,
  keyLength: 200,
  /** A line may say this much at once, and this much more each second. Pictures cost one more for each 64 KiB. */
  burst: 300,
  perSecond: 20,
  /** One request on a line over plain requests. As much as a Durable Object takes in one message of a WebSocket. */
  requestBytes: 32 * MIB,
});
export const LIVE_TIMES = Object.freeze({
  /** A room is erased this long after the last computer left. */
  keepMs: 24 * 3_600_000,
  /** A computer says that it is there this often, and the room answers without waking up. */
  pingMs: 20_000,
  /** A line that was silent this long is dead. A browser lets a page that is not on the screen speak once a minute. */
  silentMs: 150_000,
  /** How often a room asks whether the group may still be there. */
  checkMs: 10 * 60_000,
  /** On a line over plain requests, a request without news is answered after this time, before a proxy cuts it. */
  holdMs: 25_000,
  /** Such a line is dead when its computer asked for nothing this long. */
  goneMs: 30_000,
});
/** Goes up when an older app could not read the messages or things of a newer one. */
const MESSAGES = 1;
export const liveVersion = (projectVersion: number) => projectVersion * 1000 + MESSAGES;
export const LIVE_PING = 'ping';
export const LIVE_PONG = 'pong';

/** Nobody has a name here: a computer is a color. The app's blue is not among them, because a blue ring is one's own choice. */
export const LIVE_COLORS = ['Orange', 'Purple', 'Green', 'Pink', 'Navy', 'Teal'] as const;
export type LiveColor = (typeof LIVE_COLORS)[number];
/** Where somebody is: the step, and the thing that they chose there. `away`: their page is not on the screen. */
export type LivePlace = { stage: string; key?: string; away?: boolean };
export type LivePerson = { color: LiveColor; place?: LivePlace };
/** One thing of a project as somebody left it (utils/sharedEdits.ts). `null` takes it away. */
export type LiveEdit = { key: string; value: unknown };
/** The version of the class that has everything up to `seq`. */
export type LiveSaved = { rev: number; versionId: string | null; seq: number };

/** What a computer says of itself in the address of its line. `open` starts a room with a code, and without it there has to be one. */
export type LiveHello = {
  client: string;
  /** Of the project and of these messages (`liveVersion`). All computers of a room have the same. */
  version: number;
  /** Lets a computer that was here before in again, without counting as another try of a code. */
  pass?: string;
  open?: boolean;
};

export type ToRoom =
  /** The project of the first computer. Replaces what the room has only while nobody else is there. */
  | { type: 'open'; version: number; things: LiveEdit[]; saved?: LiveSaved }
  /** `n` counts the edits of this computer, so that one that is sent again counts once. */
  | { type: 'edit'; n: number; edits: LiveEdit[]; whole?: boolean }
  | { type: 'place'; place: LivePlace }
  /** The class has the project of a group without this computer having saved it: somebody chose the version of the class. */
  | { type: 'saved'; saved: LiveSaved };

export type FromRoom =
  /** `things` is not there while the room is empty. `n` is the last edit of this computer that the room has. `pass` is empty the second time. */
  | { type: 'joined'; color: LiveColor; pass: string; n: number; seq: number; things?: LiveEdit[]; saved?: LiveSaved; people: LivePerson[] }
  /** Everybody gets every edit. The computer that sent it gets only its place in the order. */
  | { type: 'edit'; seq: number; from: LiveColor; n: number; edits?: LiveEdit[]; whole?: boolean }
  | { type: 'people'; people: LivePerson[] }
  | { type: 'saved'; saved: LiveSaved };

/**
 * A line over plain requests, for a network that lets no WebSocket through. Each is a POST. The first one has the same address
 * as a WebSocket, and its answer names the line, which only this computer knows then. All others carry one of these.
 */
export type PlainRequest =
  /** Answered as soon as there is something after the first `got` messages. */
  | { line: string; got: number }
  /** What this computer says, after the `said` messages that arrived. `bye`: nothing more comes. */
  | { line: string; said: number; messages: string[]; bye?: boolean };
/** The messages are those of a WebSocket. `closed`: the line is over, with the code that a WebSocket would close with. */
export type PlainAnswer = { messages: readonly string[]; closed?: number; line?: string };

/**
 * Why the room closed a line. Anything else is a lost connection, and the computer tries again. `open`: the computer only asked
 * (`look=1`) whether a line comes through.
 */
export const LIVE_CLOSED = Object.freeze({
  open: 4200,
  notFound: 4404, taken: 4408, full: 4409, version: 4426, tooLarge: 4413, tooMany: 4429, denied: 4401, bad: 4400,
});

export const LIVE_CODE_LENGTH = 6;
const CODE = new RegExp(`^[${CLASS_CODE_ALPHABET}]{${LIVE_CODE_LENGTH}}$`);
/** Uppercases and drops spaces and hyphens; null unless it is a code of a room. */
export const normalizeLiveCode = (input: unknown): string | null => {
  const code = typeof input === 'string' && input.length < 40 ? input.toUpperCase().replace(/[\s-]/g, '') : '';
  return CODE.test(code) ? code : null;
};
/** 31 letters go into 248 of the 256 values of a byte; the others are drawn again. */
export const newLiveCode = (random: (bytes: number) => Uint8Array = bytes => crypto.getRandomValues(new Uint8Array(bytes))) => {
  let code = '';
  while (code.length < LIVE_CODE_LENGTH) {
    for (const byte of random(LIVE_CODE_LENGTH)) if (byte < 248 && code.length < LIVE_CODE_LENGTH) code += CLASS_CODE_ALPHABET[byte % 31];
  }
  return code;
};
