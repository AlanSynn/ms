// The slice of Bun's built-in SQLite module that scripts/class-dev-adapters.ts
// uses. The project's tsconfig loads Node types only, so Bun's globals stay out
// of the app's type surface.
declare module 'bun:sqlite' {
  export type SQLQueryBindings = string | number | bigint | boolean | null | Uint8Array;
  export interface Statement<Row = any> {
    all(...params: SQLQueryBindings[]): Row[];
    get(...params: SQLQueryBindings[]): Row | null;
    run(...params: SQLQueryBindings[]): { changes: number; lastInsertRowid: number | bigint };
    finalize(): void;
  }
  export class Database {
    constructor(filename?: string);
    exec(sql: string): void;
    query<Row = any>(sql: string): Statement<Row>;
    /** An uncached statement, finalized by the caller. */
    prepare<Row = any>(sql: string): Statement<Row>;
    transaction<Args extends unknown[], Result>(fn: (...args: Args) => Result): (...args: Args) => Result;
    close(): void;
  }
}
