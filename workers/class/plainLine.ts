// A line over plain requests, for a network that lets no WebSocket through (docs/class-space.md, Working together). The computer
// always has one request open, which is answered as soon as there is something to say, and says something with another one. Both
// sides count the messages, so a request that the network cut can be sent again. The line is only in the memory of its room:
// when the room restarts, the computer joins again, as after a lost WebSocket.
import { LIVE_LIMITS, LIVE_TIMES, type PlainAnswer } from '../../shared/liveProtocol';
import { json } from './http';
import type { RoomLine, Timers } from './platform';

export const plainAnswer = (messages: readonly string[], closed?: number, line?: string) => json({ messages, closed, line } satisfies PlainAnswer);

export class PlainLine implements RoomLine {
  /** New for each answer to a computer that joins. When the network sends that request twice, the computer knows only one of them. */
  readonly id = crypto.randomUUID();
  private seat: unknown = null;
  /** What the computer has not confirmed yet. It has `got` messages before these. */
  private waiting: string[] = [];
  private got = 0;
  private heard = 0;
  private closed?: number;
  private answer?: () => void;
  private timer: unknown;

  constructor(private readonly timers: Timers, private readonly silent: () => void) {}

  serializeAttachment(value: unknown) { this.seat = value; }
  deserializeAttachment() { return this.seat; }

  send(text: string) {
    if (this.closed !== undefined) return;
    this.waiting.push(text);
    this.answer?.();
    // It asks, and never says that anything arrived.
    if (this.waiting.reduce((sum, { length }) => sum + length, 0) > 2 * LIVE_LIMITS.roomBytes) this.silent();
  }
  close(code = 1000) {
    this.closed = code;
    this.answer?.();
    this.timers.clear(this.timer);
  }

  /** What came after the first `got` messages: now, or as soon as there is something. */
  listen(got: number): Promise<Response> {
    // The network cut the request before this one.
    this.answer?.();
    this.waiting.splice(0, Math.max(0, got - this.got));
    this.got = Math.max(this.got, got);
    return new Promise(resolve => {
      const answer = () => {
        this.answer = undefined;
        this.after(LIVE_TIMES.goneMs, this.silent);
        resolve(plainAnswer(this.waiting, this.closed, this.got ? undefined : this.id));
      };
      if (this.waiting.length) { answer(); return; }
      this.answer = answer;
      this.after(LIVE_TIMES.holdMs, answer);
    });
  }
  /** The answer to what the computer said: nothing, or that the line is over because of it. */
  state() { return plainAnswer([], this.closed); }
  /** What is new of these messages. The computer said `said` others before them. */
  hear<T>(said: number, messages: readonly T[]) {
    const fresh = messages.slice(Math.max(0, this.heard - said));
    this.heard = Math.max(this.heard, said + messages.length);
    return fresh;
  }
  private after(ms: number, run: () => void) {
    this.timers.clear(this.timer);
    this.timer = this.timers.set(run, ms);
  }
}
