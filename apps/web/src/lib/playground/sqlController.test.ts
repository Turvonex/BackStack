import { describe, expect, it, vi } from "vitest";
import { seedFor } from "./databases";
import type { PgSession, SqlBatch } from "./pgSession";
import { makeSqlController, type SqlState } from "./sqlController";

const batch = (n: number): SqlBatch => ({ results: [{ columns: ["n"], values: [[n]] }], error: null, changes: 0, truncated: false });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((done) => setTimeout(done, 0));

function setup() {
  const session = {
    exec: vi.fn(async () => batch(1)),
    reset: vi.fn(async (_seed: string) => {}),
    close: vi.fn(async () => {}),
  } satisfies PgSession;
  const opening = deferred<PgSession>();
  const open = vi.fn((_seed: string) => opening.promise);
  const save = vi.fn();
  let state: SqlState = { ready: false, started: false, failed: null, batch: null };
  const controller = makeSqlController({ open, db: "bookshop", save, onChange: (s) => (state = s) });
  const ready = async () => {
    opening.resolve(session);
    await flush();
  };
  return { session, opening, open, save, controller, ready, state: () => state };
}

describe("sqlController", () => {
  it("opens the chosen database and is not ready until it has", async () => {
    const s = setup();
    expect(s.open).toHaveBeenCalledWith(seedFor("bookshop"));
    await s.controller.run("select 1");
    expect(s.session.exec).not.toHaveBeenCalled();
    expect(s.state().ready).toBe(false);
    await s.ready();
    expect(s.state().ready).toBe(true);
    await s.controller.run("select 1");
    expect(s.state().batch).toEqual(batch(1));
  });

  it("switching rebuilds from the new seed, saves the query with the choice and clears the results", async () => {
    const s = setup();
    await s.ready();
    await s.controller.run("select 1");
    const done = s.controller.switchTo("notes@14", "select 2");
    expect(s.state()).toEqual({ ready: false, started: true, failed: null, batch: null });
    expect(s.save).toHaveBeenCalledWith("select 2", "notes@14");
    await done;
    expect(s.session.reset).toHaveBeenCalledWith(seedFor("notes@14"));
    expect(s.state().ready).toBe(true);
  });

  it("switches to sample with the playground's seed, not the raw sample script", async () => {
    const s = setup();
    await s.ready();
    await s.controller.switchTo("sample", null);
    expect(s.session.reset).toHaveBeenCalledWith(seedFor("sample"));
  });

  it.each(["switch", "reset"])("drops the results of a query that started before a %s", async (how) => {
    const s = setup();
    await s.ready();
    const slow = deferred<SqlBatch>();
    s.session.exec.mockReturnValueOnce(slow.promise);
    const running = s.controller.run("select slow");
    await flush();
    await (how === "switch" ? s.controller.switchTo("empty", null) : s.controller.reset());
    slow.resolve(batch(9));
    await running;
    expect(s.state()).toEqual({ ready: true, started: true, failed: null, batch: null });
  });

  // Unedited lesson code: saving it, or its database alone, would break the learner's saved pair.
  it("saves nothing on a switch when the query isn't the learner's", async () => {
    const s = setup();
    await s.ready();
    await s.controller.switchTo("empty", null);
    expect(s.save).not.toHaveBeenCalled();
    expect(s.session.reset).toHaveBeenCalledWith(seedFor("empty"));
  });

  it("reset rebuilds the current database without saving", async () => {
    const s = setup();
    await s.ready();
    await s.controller.switchTo("empty", "select 1");
    s.save.mockClear();
    await s.controller.reset();
    expect(s.session.reset).toHaveBeenLastCalledWith(seedFor("empty"));
    expect(s.save).not.toHaveBeenCalled();
  });

  it("stays busy until the last of two switches is done", async () => {
    const s = setup();
    await s.ready();
    const first = deferred<void>();
    const second = deferred<void>();
    s.session.reset.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const a = s.controller.switchTo("empty", null);
    const b = s.controller.switchTo("sample", null);
    first.resolve();
    await a;
    expect(s.state().ready).toBe(false);
    second.resolve();
    await b;
    expect(s.state().ready).toBe(true);
  });

  it("a switch while Postgres is still loading rebuilds once it has", async () => {
    const s = setup();
    const switching = s.controller.switchTo("empty", null);
    expect(s.session.reset).not.toHaveBeenCalled();
    await s.ready();
    await switching;
    expect(s.session.reset).toHaveBeenCalledWith(seedFor("empty"));
    expect(s.state().ready).toBe(true);
  });

  it("says so when Postgres cannot load", async () => {
    const s = setup();
    s.opening.reject(new Error("offline"));
    await flush();
    expect(s.state()).toEqual({ ready: false, started: false, failed: "load", batch: null });
  });

  it("after a failed rebuild nothing runs until a Reset succeeds", async () => {
    const s = setup();
    await s.ready();
    s.session.reset.mockRejectedValueOnce(new Error("no memory")).mockRejectedValueOnce(new Error("still none"));
    await s.controller.switchTo("empty", null);
    expect(s.state()).toEqual({ ready: false, started: true, failed: "rebuild", batch: null });
    await s.controller.reset();
    expect(s.state().failed).toBe("rebuild");
    await s.controller.run("select 1");
    expect(s.session.exec).not.toHaveBeenCalled();
    await s.controller.reset();
    expect(s.state()).toEqual({ ready: true, started: true, failed: null, batch: null });
  });

  // The picker waits only for the first start; a switch made while loading must not leave it disabled.
  it("counts as started once Postgres loads, even mid-switch", async () => {
    const s = setup();
    const slow = deferred<void>();
    s.session.reset.mockReturnValueOnce(slow.promise);
    const switching = s.controller.switchTo("empty", null);
    expect(s.state().started).toBe(false);
    await s.ready();
    expect(s.state()).toEqual({ ready: false, started: true, failed: null, batch: null });
    slow.resolve();
    await switching;
    expect(s.state().ready).toBe(true);
  });

  it("closes a session that finishes opening after the tab has gone", async () => {
    const s = setup();
    s.controller.close();
    await s.ready();
    expect(s.session.close).toHaveBeenCalled();
    expect(s.state().ready).toBe(false);
  });
});
