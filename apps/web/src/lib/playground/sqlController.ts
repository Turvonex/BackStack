/** The SQL tab's state, kept out of React so it can be tested without a DOM. */

import { seedFor, type DbName } from "./databases";
import type { PgSession, SqlBatch } from "./pgSession";

/**
 * `ready`: a query can run. `started`: Postgres has loaded, so databases can be switched and rebuilt.
 * `failed`: Postgres never loaded, or the last rebuild didn't finish.
 */
export type SqlState = { ready: boolean; started: boolean; failed: "load" | "rebuild" | null; batch: SqlBatch | null };

export type SqlController = {
  run(sql: string): Promise<void>;
  reset(): Promise<void>;
  /** `query` is the learner's own editor text, saved with the choice; null when it is unedited lesson code. */
  switchTo(db: DbName, query: string | null): Promise<void>;
  close(): void;
};

type Options = {
  open: (seed: string) => Promise<PgSession>;
  db: DbName;
  /** Keeps the learner's query with their choice of database. */
  save: (query: string, db: DbName) => void;
  onChange: (state: SqlState) => void;
};

export function makeSqlController({ open, db, save, onChange }: Options): SqlController {
  let current = db;
  let state: SqlState = { ready: false, started: false, failed: null, batch: null };
  // Moves on with every rebuild, so whatever an older database still owes is dropped.
  let generation = 0;
  let closed = false;

  const update = (patch: Partial<SqlState>) => {
    if (closed) return;
    state = { ...state, ...patch };
    onChange(state);
  };

  const opening = open(seedFor(db));
  opening.then(
    () => update({ started: true, ready: generation === 0 }),
    () => update({ failed: "load" }),
  );

  async function rebuild() {
    const mine = ++generation;
    const seed = seedFor(current);
    update({ ready: false, failed: null, batch: null });
    try {
      await (await opening).reset(seed);
      if (mine === generation) update({ ready: true });
    } catch {
      // Nothing runs on a half-built database; Reset tries again.
      if (mine === generation) update({ failed: state.started ? "rebuild" : "load" });
    }
  }

  return {
    async run(sql) {
      if (!state.ready) return;
      const mine = generation;
      const batch = await (await opening).exec(sql);
      if (mine === generation) update({ batch });
    },
    reset: rebuild,
    switchTo(next, query) {
      current = next;
      if (query !== null) save(query, next);
      return rebuild();
    },
    close() {
      closed = true;
      opening.then(
        (session) => session.close(),
        () => {},
      );
    },
  };
}
