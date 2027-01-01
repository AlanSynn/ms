// A room where several computers work in one project (docs/class-space.md, Working together): one Durable Object for each
// project that is open. It gives every edit its place in one order, keeps the last one of each thing, and tells the others.
// It does not read what is in an edit. While nobody edits it sleeps and costs nothing: what it needs is in its storage and
// on its lines. It is erased a day after the last computer left. A computer without a WebSocket keeps it awake (plainLine.ts).
import {
  LIVE_CLOSED, LIVE_COLORS, LIVE_LIMITS, LIVE_PING, LIVE_PONG, LIVE_TIMES,
  type FromRoom, type LiveColor, type LiveEdit, type LiveHello, type LivePlace, type LiveSaved,
} from '../../shared/liveProtocol';
import { PlainLine, plainAnswer } from './plainLine';
import type { ClassEnv, RoomContext, RoomLine, Timers } from './platform';
import { openGroupSessions } from './sessions';

declare const WebSocketPair: new () => { 0: unknown; 1: RoomLine & { accept(): void } };
declare const WebSocketRequestResponsePair: new (request: string, response: string) => unknown;

/** Who is at the other end of a line. `session` is the hash of a group session, and an invited computer has none. */
type Seat = { client: string; color: LiveColor; since: number; place?: LivePlace; session?: string };
/** What the Worker says of a computer that it lets in (live.ts). `plain`: it comes without a WebSocket. */
export type Admission = { hello: LiveHello; pass: string; project?: { id: string; session: string }; plain: boolean };
export const ADMISSION_HEADER = 'X-Live-Admission';

const KEY = new RegExp(`^[a-z]{1,20}(?:-[a-z]{1,20})?(?:\\.[a-z]{1,20})?(?:/[^\\u0000-\\u001f]{1,${LIVE_LIMITS.keyLength}})?$`);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;

const upgraded = (line: unknown) => new Response(null, { status: 101, webSocket: line } as ResponseInit);
/** A browser learns nothing from a refused WebSocket, so a computer that may not come in gets a line that closes with the reason. */
export const refuseLine = (code: number, plain: boolean): Response => {
  if (plain) return plainAnswer([], code);
  const { 0: outside, 1: inside } = new WebSocketPair();
  inside.accept();
  // It can take a while until a browser hears of the close, and a WebSocket that says nothing does not come through.
  inside.send(LIVE_PONG);
  inside.close(code);
  return upgraded(outside);
};

class Refused extends Error { constructor(readonly code: number) { super(`Closed with ${code}`); } }

const readPlace = (value: unknown): LivePlace => {
  if (!isRecord(value) || typeof value.stage !== 'string' || value.stage.length > 20) throw new Refused(LIVE_CLOSED.bad);
  const key = value.key === undefined || (typeof value.key === 'string' && KEY.test(value.key)) ? value.key as string | undefined : undefined;
  return { stage: value.stage, ...(key && { key }), ...(value.away === true && { away: true }) };
};
const readSaved = (value: unknown): LiveSaved | undefined =>
  isRecord(value) && isCount(value.rev) && isCount(value.seq) && (value.versionId === null || (typeof value.versionId === 'string' && value.versionId.length <= 64))
    ? { rev: value.rev, versionId: value.versionId, seq: value.seq } : undefined;
/** The things as they are stored: the room only has to know their names and how large they are. */
const readThings = (value: unknown): { key: string; text: string }[] => {
  if (!Array.isArray(value) || !value.length || value.length > LIVE_LIMITS.things) throw new Refused(LIVE_CLOSED.bad);
  return value.map((edit: unknown) => {
    if (!isRecord(edit) || typeof edit.key !== 'string' || !KEY.test(edit.key) || edit.value === undefined) throw new Refused(LIVE_CLOSED.bad);
    const text = JSON.stringify(edit.value);
    if (text.length > LIVE_LIMITS.thingBytes) throw new Refused(LIVE_CLOSED.tooLarge);
    return { key: edit.key, text };
  });
};

export class LiveRoom {
  /** The size of each thing. Not there after the room slept, and `null` for a room that keeps nothing. */
  private sizes: Map<string, number> | null | undefined;
  private budgets = new WeakMap<RoomLine, { left: number; at: number }>();
  private looked = 0;
  private checked = 0;
  /** The lines without a WebSocket. A room with one of them does not sleep. */
  private plain = new Map<string, PlainLine>();

  constructor(private readonly ctx: RoomContext, private readonly env: ClassEnv, private readonly now: () => number = () => Date.now(),
    private readonly timers: Timers = { set: (run, ms) => setTimeout(run, ms), clear: handle => clearTimeout(handle as number) }) {
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(LIVE_PING, LIVE_PONG));
  }

  private sql<T = Record<string, unknown>>(query: string, ...values: unknown[]) { return this.ctx.storage.sql.exec<T>(query, ...values).toArray(); }

  /** A room that nobody opened writes nothing, so that a mistyped code leaves nothing behind. */
  private things() {
    if (this.sizes === undefined) {
      const exists = this.sql("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'things'").length > 0;
      this.sizes = exists ? new Map(this.sql<{ key: string; size: number }>('SELECT key, LENGTH(value) AS size FROM things').map(({ key, size }) => [key, size])) : null;
    }
    return this.sizes;
  }
  private read<T>(key: string): T | undefined {
    const [row] = this.things() ? this.sql<{ value: string }>('SELECT value FROM about WHERE key = ?', key) : [];
    return row && JSON.parse(row.value) as T;
  }
  private write(key: string, value: unknown) { this.sql('INSERT OR REPLACE INTO about (key, value) VALUES (?, ?)', key, JSON.stringify(value)); }
  private seq() { return this.things() ? Number(this.sql<{ seq: number | null }>('SELECT MAX(seq) AS seq FROM computers')[0].seq ?? 0) : 0; }
  private computer(client: string) {
    return this.things() ? this.sql<{ n: number; color: LiveColor }>('SELECT n, color FROM computers WHERE client = ?', client)[0] : undefined;
  }

  /** The open lines, longest there first. */
  private lines() {
    return [...this.ctx.getWebSockets(), ...this.plain.values()].flatMap(line => {
      const seat = line.deserializeAttachment() as Seat | null;
      return seat ? [{ line, seat }] : [];
    }).sort((a, b) => a.seat.since - b.seat.since);
  }
  private tell(message: FromRoom, except?: RoomLine) {
    const text = JSON.stringify(message);
    this.lines().forEach(({ line }) => { if (line !== except) this.send(line, text); });
  }
  private send(line: RoomLine, message: FromRoom | string) {
    try { line.send(typeof message === 'string' ? message : JSON.stringify(message)); } catch { /* The line closes, and the others hear of it then. */ }
  }
  private people() { return this.lines().map(({ seat }) => ({ color: seat.color, ...(seat.place && { place: seat.place }) })); }
  private tellPeople() { this.tell({ type: 'people', people: this.people() }); }
  private close(line: RoomLine, code: number) {
    line.serializeAttachment(null);
    if (line instanceof PlainLine) this.plain.delete(line.id);
    try { line.close(code); } catch { /* It is closed already. */ }
  }
  /** When the computer last said that it is there. A plain line that falls silent closes by itself. */
  private lastSign({ line, seat }: { line: RoomLine; seat: Seat }) {
    return line instanceof PlainLine ? this.now() : Math.max(seat.since, this.ctx.getWebSocketAutoResponseTimestamp(line)?.getTime() ?? 0);
  }
  /** A computer that lost its connection or went to sleep does not say so. It keeps no color and saves nothing for the others. */
  private closeSilent() {
    const before = this.now() - LIVE_TIMES.silentMs;
    const silent = this.lines().filter(line => this.lastSign(line) < before);
    silent.forEach(({ line }) => this.close(line, 1001));
    return silent.length > 0;
  }

  /** What `joined` says, with the things as they are stored. */
  private joined(line: RoomLine, seat: Seat, pass: string) {
    const known = this.computer(seat.client);
    const { type, ...rest }: Extract<FromRoom, { type: 'joined' }> = {
      type: 'joined', color: seat.color, pass, n: known?.n ?? 0, seq: this.seq(), saved: this.read<LiveSaved>('saved'), people: this.people(),
    };
    const things = this.things() ? `,"things":[${this.sql<{ key: string; value: string }>('SELECT key, value FROM things ORDER BY key')
      .map(({ key, value }) => `{"key":${JSON.stringify(key)},"value":${value}}`).join(',')}]` : '';
    this.send(line, `{"type":"${type}"${things},${JSON.stringify(rest).slice(1)}`);
  }

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === '/end') return this.end();
    if (path === '/saved') {
      const saved = readSaved(await request.json());
      if (saved && this.things()) this.save(saved);
      return new Response(null, { status: 204 });
    }
    if (path === '/plain') return this.onPlain(await request.json());
    return this.join(JSON.parse(request.headers.get(ADMISSION_HEADER) ?? '') as Admission);
  }

  private join({ hello, pass, project, plain }: Admission): Response | Promise<Response> {
    const refuse = (code: number) => refuseLine(code, plain);
    this.lines().filter(({ seat }) => seat.client === hello.client).forEach(({ line }) => this.close(line, 1000));
    this.closeSilent();
    const lines = this.lines();
    const known = this.computer(hello.client);
    // Only somebody who invites starts a room with a code. A group's project is always somebody's to open.
    if (!project && !hello.open && !this.things()) return refuse(LIVE_CLOSED.notFound);
    if (!project && hello.open && this.things() && !known) return refuse(LIVE_CLOSED.taken);
    const version = this.read<number>('version');
    if (version !== undefined && version !== hello.version && (lines.length || version > hello.version)) return refuse(LIVE_CLOSED.version);
    const free = LIVE_COLORS.filter(color => !lines.some(({ seat }) => seat.color === color));
    if (!free.length) return refuse(LIVE_CLOSED.full);
    if (this.things()) this.sql('DELETE FROM computers WHERE client NOT IN (SELECT client FROM computers ORDER BY seq DESC LIMIT 100)');
    const { line, answer } = plain ? this.plainLine() : this.webSocket();
    const seat: Seat = {
      client: hello.client, color: known && free.includes(known.color) ? known.color : free[0],
      since: Math.max(this.now(), ...lines.map(({ seat: { since } }) => since + 1)), ...(project && { session: project.session }),
    };
    line.serializeAttachment(seat);
    if (this.things()) {
      if (version !== hello.version) this.write('version', hello.version);
      this.sql('INSERT INTO computers (client, n, seq, color) VALUES (?, 0, 0, ?) ON CONFLICT (client) DO UPDATE SET color = excluded.color', hello.client, seat.color);
    }
    this.joined(line, seat, pass);
    this.tell({ type: 'people', people: this.people() }, line);
    return answer();
  }
  private webSocket(): { line: RoomLine; answer: () => Response } {
    const { 0: outside, 1: line } = new WebSocketPair();
    this.ctx.acceptWebSocket(line);
    return { line, answer: () => upgraded(outside) };
  }
  private plainLine() {
    const line = new PlainLine(this.timers, () => void this.webSocketClose(line));
    this.plain.set(line.id, line);
    return { line, answer: () => line.listen(0) };
  }
  /** A computer without a WebSocket asks for what is new, or says something. */
  private async onPlain(asked: unknown): Promise<Response> {
    const { line: id, got, said, messages, bye } = isRecord(asked) ? asked : {};
    const line = this.plain.get(String(id));
    // The room restarted, or the computer was silent for too long. It joins again.
    if (!line) return plainAnswer([], 1001);
    if (isCount(got)) return line.listen(got);
    if (!isCount(said) || !Array.isArray(messages)) return plainAnswer([], LIVE_CLOSED.bad);
    for (const message of line.hear(said, messages)) await this.webSocketMessage(line, message);
    if (bye) await this.webSocketClose(line);
    return line.state();
  }

  /** `false`: this line said more than a person can do. */
  private spend(line: RoomLine, size: number) {
    const now = this.now();
    const budget = this.budgets.get(line) ?? { left: LIVE_LIMITS.burst, at: now };
    const left = Math.min(LIVE_LIMITS.burst, budget.left + (now - budget.at) / 1000 * LIVE_LIMITS.perSecond) - 1 - Math.floor(size / 65_536);
    this.budgets.set(line, { left, at: now });
    return left >= 0;
  }

  async webSocketMessage(line: RoomLine, message: string | ArrayBuffer): Promise<void> {
    const seat = line.deserializeAttachment() as Seat | null;
    if (!seat) return;
    try {
      if (typeof message !== 'string') throw new Refused(LIVE_CLOSED.bad);
      if (!this.spend(line, message.length)) throw new Refused(LIVE_CLOSED.tooMany);
      // On a WebSocket this is answered without waking the room.
      if (message === LIVE_PING) { this.send(line, LIVE_PONG); return; }
      let said: unknown;
      try { said = JSON.parse(message); } catch { throw new Refused(LIVE_CLOSED.bad); }
      if (!isRecord(said)) throw new Refused(LIVE_CLOSED.bad);
      if (said.type === 'place') {
        line.serializeAttachment({ ...seat, place: readPlace(said.place) });
        this.tellPeople();
      } else if (said.type === 'saved' && seat.session) {
        const saved = readSaved(said.saved);
        if (saved && this.things()) this.save(saved);
      } else if (said.type === 'open') this.open(line, seat, said);
      else if (said.type === 'edit') this.edit(line, seat, said);
      else throw new Refused(LIVE_CLOSED.bad);
    } catch (error) {
      // Only what this line said can go wrong here. The others go on.
      this.close(line, error instanceof Refused ? error.code : LIVE_CLOSED.bad);
      this.left();
      return;
    }
    if (this.now() - this.looked > LIVE_TIMES.pingMs) {
      this.looked = this.now();
      if (this.closeSilent()) this.tellPeople();
    }
    await this.check();
  }

  /** The teacher can close the class or make a new card, and I can suspend an account, while a group is working. */
  private async check() {
    if (this.now() - this.checked < LIVE_TIMES.checkMs) return;
    this.checked = this.now();
    const seats = this.lines().filter(({ seat }) => seat.session);
    if (!seats.length) return;
    const open = await openGroupSessions(this.env.DB, [...new Set(seats.map(({ seat }) => seat.session!))], this.now());
    const out = seats.filter(({ seat }) => !open.has(seat.session!));
    out.forEach(({ line }) => this.close(line, LIVE_CLOSED.denied));
    if (out.length) this.left();
  }

  private put(things: readonly { key: string; text: string }[]) {
    const sizes = this.things()!;
    const after = new Map(sizes);
    things.forEach(({ key, text }) => { if (text === 'null') after.delete(key); else after.set(key, text.length); });
    if (after.size > LIVE_LIMITS.things || [...after.values()].reduce((sum, size) => sum + size, 0) > LIVE_LIMITS.roomBytes) throw new Refused(LIVE_CLOSED.tooLarge);
    things.forEach(({ key, text }) => {
      if (text !== 'null') this.sql('INSERT OR REPLACE INTO things (key, value) VALUES (?, ?)', key, text);
      else if (sizes.has(key)) this.sql('DELETE FROM things WHERE key = ?', key);
    });
    this.sizes = after;
  }
  private count(seat: Seat, n: number) {
    const seq = this.seq() + 1;
    this.sql('INSERT OR REPLACE INTO computers (client, n, seq, color) VALUES (?, ?, ?, ?)', seat.client, n, seq, seat.color);
    return seq;
  }

  private open(line: RoomLine, seat: Seat, said: Record<string, unknown>) {
    const things = readThings(said.things);
    if (!isCount(said.version)) throw new Refused(LIVE_CLOSED.bad);
    const others = this.lines().filter(({ line: other }) => other !== line);
    // Two computers of a group come at the same moment, and the first one brought the project.
    if (this.things() && (!seat.session || others.length)) return this.joined(line, seat, '');
    if (!this.things()) {
      this.sql('CREATE TABLE things (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID');
      this.sql('CREATE TABLE computers (client TEXT PRIMARY KEY, n INTEGER NOT NULL, seq INTEGER NOT NULL, color TEXT NOT NULL) WITHOUT ROWID');
      this.sql('CREATE TABLE about (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID');
    } else this.sql('DELETE FROM things');
    this.sizes = new Map();
    try { this.put(things); } catch (error) {
      void this.erase();
      throw error;
    }
    this.write('version', said.version);
    const seq = this.count(seat, this.computer(seat.client)?.n ?? 0);
    const saved = readSaved(said.saved);
    if (saved) this.write('saved', { ...saved, seq: saved.seq && seq });
    void this.ctx.storage.setAlarm(this.now() + LIVE_TIMES.keepMs);
    this.send(line, { type: 'edit', seq, from: seat.color, n: 0 });
    others.forEach(other => this.joined(other.line, other.seat, ''));
    return undefined;
  }

  private edit(line: RoomLine, seat: Seat, said: Record<string, unknown>) {
    if (!isCount(said.n) || !this.things()) throw new Refused(LIVE_CLOSED.bad);
    const things = readThings(said.edits);
    // Sent again after a lost connection, although it had arrived.
    if (said.n <= (this.computer(seat.client)?.n ?? 0)) return;
    this.put(things);
    const seq = this.count(seat, said.n);
    const whole = said.whole === true ? { whole: true } : {};
    this.send(line, { type: 'edit', seq, from: seat.color, n: said.n });
    this.tell({ type: 'edit', seq, from: seat.color, n: said.n, edits: said.edits as LiveEdit[], ...whole }, line);
  }

  /** The class has a version with everything up to `seq` (projects.ts tells). */
  private save(saved: LiveSaved) {
    const before = this.read<LiveSaved>('saved');
    if (before && (before.rev > saved.rev || (before.rev === saved.rev && before.seq >= saved.seq))) return;
    this.write('saved', saved);
    this.tell({ type: 'saved', saved });
  }

  async webSocketClose(line: RoomLine): Promise<void> {
    if (!line.deserializeAttachment()) return;
    this.close(line, 1000);
    this.left();
  }
  async webSocketError(line: RoomLine): Promise<void> { await this.webSocketClose(line); }

  private left() {
    if (this.lines().length) this.tellPeople();
    else if (this.things()) {
      this.write('left', this.now());
      void this.ctx.storage.setAlarm(this.now() + LIVE_TIMES.keepMs);
    }
  }

  /** A line can end without a word. So the room looks once a day whether anybody is still there. */
  async alarm(): Promise<void> {
    if (!this.things()) return;
    const last = Math.max(this.read<number>('left') ?? 0, ...this.lines().map(line => this.lastSign(line)));
    this.closeSilent();
    this.checked = 0;
    await this.check();
    if (this.lines().length) await this.ctx.storage.setAlarm(this.now() + LIVE_TIMES.keepMs);
    else if (this.now() - last < LIVE_TIMES.keepMs) await this.ctx.storage.setAlarm(last + LIVE_TIMES.keepMs);
    else await this.erase();
  }

  private async erase() {
    this.sizes = null;
    await this.ctx.storage.deleteAll();
  }
  /** The project, its group or its class is gone, or the group has a new card. */
  private async end() {
    this.lines().forEach(({ line }) => this.close(line, LIVE_CLOSED.denied));
    if (this.things()) await this.erase();
    return new Response(null, { status: 204 });
  }
}
