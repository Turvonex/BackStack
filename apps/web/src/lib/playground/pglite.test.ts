import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The loader fetches PGlite's files by URL, as the browser does. Serve them from node_modules.
const dist = path.dirname(createRequire(import.meta.url).resolve("@electric-sql/pglite"));
const fetched: string[] = [];
const serve = async (input: string | URL) => {
  const name = path.basename(new URL(String(input), "http://localhost").pathname);
  fetched.push(name);
  const type = name.endsWith(".wasm") ? "application/wasm" : "application/octet-stream";
  return new Response(readFileSync(path.join(dist, name)), { headers: { "content-type": type } });
};

beforeEach(() => {
  fetched.length = 0;
  vi.resetModules();
  vi.stubGlobal("fetch", vi.fn(serve));
});
afterEach(() => vi.unstubAllGlobals());

const load = async () => (await import("./pglite")).loadPglite;

describe("loadPglite", () => {
  it("downloads each file once and makes independent, empty databases", async () => {
    const loadPglite = await load();
    const [create, again] = await Promise.all([loadPglite(), loadPglite()]);
    expect(again).toBe(create);
    const a = await create();
    await a.exec("create table t (id int); create role reader;");
    const b = await create();
    try {
      const count = async (sql: string) => (await b.query<{ n: number }>(sql)).rows[0]!.n;
      expect(await count("select count(*)::int as n from pg_tables where tablename = 't'")).toBe(0);
      expect(await count("select count(*)::int as n from pg_roles where rolname = 'reader'")).toBe(0);
      expect((await b.query<{ version: string }>("select version()")).rows[0]!.version).toMatch(/^PostgreSQL 19\./);
    } finally {
      await a.close();
      await b.close();
    }
    expect([...fetched].sort()).toEqual(["initdb.wasm", "pglite.data", "pglite.wasm"]);
  }, 60_000);

  it("tries again after a failed download", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("gone", { status: 404 })));
    const loadPglite = await load();
    await expect(loadPglite()).rejects.toThrow(/404/);
    vi.stubGlobal("fetch", vi.fn(serve));
    await expect(loadPglite()).resolves.toBeTypeOf("function");
  }, 60_000);
});
