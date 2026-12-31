import type { PGlite } from "@electric-sql/pglite";
import type { ResultTable } from "@/lib/tryit/sql";

/** What one Run gives back: a table per statement that returns rows, the first error, and rows changed. */
export type SqlBatch = { results: ResultTable[]; error: string | null; changes: number; truncated: boolean };

export type PgSession = { exec(sql: string): Promise<SqlBatch>; reset(seed: string): Promise<void>; close(): Promise<void> };

/** Rows kept per result; a runaway query must not fill the tab's memory. */
const MAX_ROWS = 1000;
/** date, timestamp (no zone), bytea and their arrays: a JavaScript value would shift or garble them, so keep Postgres' text. */
const KEEP_TEXT = new Set([17, 1082, 1114, 1001, 1182, 1115]);

// PGlite hangs or crashes waiting for data that never comes.
const COPY_STDIN = /\bcopy\b[\s\S]*\bfrom\s+stdin\b/i;
const NO_STDIN = "COPY FROM STDIN doesn't work in the playground. Use INSERT instead.";
const CRASHED = "Postgres stopped working. Press Reset to start again.";

const json = (value: unknown) => JSON.stringify(value, (_, v) => (typeof v === "bigint" ? String(v) : v));

export function formatCell(value: unknown): string | number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" || typeof value === "number") return value;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? String(value) : value.toISOString();
  return typeof value === "object" ? json(value) : String(value);
}

/** True for Postgres' missing-table error: lesson code often needs its own CREATE TABLE first. */
export function isMissingTable(error: string | null): boolean {
  return /^relation ".*" does not exist/.test(error ?? "");
}

type Pending = { columns: string[]; types: number[]; rows: (string | null)[][] };

/** A database that keeps changes between runs until reset() replaces it with a fresh one built from `seed`. */
export async function makePgSession(create: () => Promise<PGlite>, seed: string): Promise<PgSession> {
  // Imported here so that using this module's helpers doesn't pull Postgres into the page.
  const { protocol } = await import("@electric-sql/pglite");
  let db: PGlite;
  let dead = true;

  const open = async (sql: string) => {
    db = await create();
    await db.exec(sql);
    dead = false;
  };
  const shut = async () => {
    if (dead) return; // closing a crashed instance can hang
    dead = true;
    await db.close();
  };

  const decode = (text: string | null, type: number) => {
    const parse = KEEP_TEXT.has(type) ? undefined : db.parsers[type];
    if (text === null || !parse) return text;
    const value: unknown = parse(text, type);
    // 'infinity' comes back as Infinity or an Invalid Date; show what Postgres wrote.
    const lost = value instanceof Date ? Number.isNaN(value.getTime()) : typeof value === "number" && !Number.isFinite(value);
    return lost ? text : formatCell(value);
  };

  // One operation at a time: a query must not see the database while reset() is replacing it.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn);
    queue = next;
    return next;
  };

  await open(seed);

  const session: PgSession = {
    // PGlite's exec() drops every result when one statement fails and holds all rows in memory,
    // so read the server's reply as it streams. Postgres runs the script as one transaction:
    // an error undoes whatever the script hadn't committed.
    async exec(sql) {
      const fail = (error: string): SqlBatch => ({ results: [], error, changes: 0, truncated: false });
      if (dead) return fail(CRASHED);
      if (COPY_STDIN.test(sql)) return fail(NO_STDIN);

      const tables: Pending[] = [];
      let table: Pending | null = null;
      let error: string | null = null;
      let changes = 0;
      let uncommitted = 0;
      let truncated = false;
      const parser = new protocol.Parser();
      const instance = db;
      try {
        await db.runExclusive(() =>
          db.execProtocolRawStream(protocol.serialize.query(sql), {
            onRawData: (data) =>
              parser.parse(data, (message) => {
                // The parser's message classes aren't exported, so narrow by the fields used.
                const m = message as unknown as {
                  name: string;
                  fields: unknown[];
                  text: string;
                  message: string;
                };
                if (m.name === "rowDescription") {
                  const fields = m.fields as { name: string; dataTypeID: number }[];
                  table = { columns: fields.map((f) => f.name), types: fields.map((f) => f.dataTypeID), rows: [] };
                } else if (m.name === "dataRow" && table) {
                  if (table.rows.length < MAX_ROWS) table.rows.push(m.fields as (string | null)[]);
                  else truncated = true;
                } else if (m.name === "commandComplete") {
                  if (table) tables.push(table);
                  table = null;
                  if (/^(INSERT|UPDATE|DELETE|MERGE) /.test(m.text)) uncommitted += Number(m.text.split(" ").pop());
                  else if (m.text === "COMMIT") {
                    changes += uncommitted;
                    uncommitted = 0;
                  } else if (m.text === "ROLLBACK") uncommitted = 0;
                } else if (m.name === "error") {
                  error ??= m.message;
                  table = null;
                }
              }),
          }),
        );
      } catch {
        if (db === instance) dead = true;
        return fail(CRASHED);
      }
      const results = tables.map(({ columns, types, rows }) => ({
        columns,
        values: rows.map((row) => row.map((cell, i) => decode(cell, types[i]!))),
      }));
      return { results, error, changes: error ? changes : changes + uncommitted, truncated };
    },
    async reset(next) {
      await shut();
      await open(next);
    },
    close: shut,
  };

  return {
    exec: (sql) => serial(() => session.exec(sql)),
    reset: (next) => serial(() => session.reset(next)),
    close: () => serial(() => session.close()),
  };
}
