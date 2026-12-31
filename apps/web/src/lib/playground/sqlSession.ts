import type { Database, SqlJsStatic } from "sql.js";
import type { ResultTable } from "@/lib/tryit/sql";

/** What one Run gives back: a table per statement that returns rows, the first error, and rows changed. */
export type SqlBatch = { results: ResultTable[]; error: string | null; changes: number };

export type SqlSession = { exec(sql: string): SqlBatch; reset(): void; close(): void };

/** Rows read per result; a runaway recursive query must not freeze the tab. */
const MAX_ROWS = 1000;

/** A database that keeps changes between runs until reset() rebuilds it from `seed`. */
export function makeSqlSession(SQL: SqlJsStatic, seed: string): SqlSession {
  const fresh = (): Database => {
    const db = new SQL.Database();
    db.exec(seed);
    return db;
  };
  let db = fresh();
  // getRowsModified() repeats the last write's count for statements that write nothing (CREATE, PRAGMA),
  // so a batch's changes are measured as the difference in total_changes().
  const total = (): number => Number(db.exec("select total_changes()")[0].values[0][0]);

  return {
    exec(sql) {
      const results: ResultTable[] = [];
      const before = total();
      try {
        for (const stmt of db.iterateStatements(sql)) {
          try {
            const columns = stmt.getColumnNames();
            const values: unknown[][] = [];
            while (values.length < MAX_ROWS && stmt.step()) values.push(stmt.get());
            if (columns.length > 0) results.push({ columns, values });
          } finally {
            stmt.free();
          }
        }
        return { results, error: null, changes: total() - before };
      } catch (e) {
        return { results, error: e instanceof Error ? e.message : String(e), changes: total() - before };
      }
    },
    reset() {
      db.close();
      db = fresh();
    },
    close() {
      db.close();
    },
  };
}

/** True for SQLite's "no such table" error: lesson code often needs its own CREATE TABLE first. */
export function isMissingTable(error: string | null): boolean {
  return error?.startsWith("no such table") ?? false;
}

let loading: Promise<SqlJsStatic> | null = null;

/** Loads sql.js on demand and opens a session on the sample; the wasm is served from /sql/. */
export async function loadSqlSession(): Promise<SqlSession> {
  loading ??= import("sql.js")
    .then(({ default: initSqlJs }) => initSqlJs({ locateFile: () => "/sql/sql-wasm.wasm" }))
    .catch((e) => {
      loading = null;
      throw e;
    });
  const [SQL, { SAMPLE_SQL }] = await Promise.all([loading, import("./sample")]);
  return makeSqlSession(SQL, SAMPLE_SQL);
}
