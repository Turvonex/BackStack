// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { formatCell, isMissingTable, makePgSession, type PgSession } from "./pgSession";

const create = () => PGlite.create();
const SEED = "create table seeded(a int); insert into seeded values (7);";
const TIMEOUT = 60_000;

let session: PgSession;
beforeAll(async () => {
  session = await makePgSession(create, SEED);
}, TIMEOUT);
afterAll(() => session.close());
afterEach(() => session.reset(SEED), TIMEOUT);

const rows = async (sql: string) => (await session.exec(sql)).results[0]?.values;

describe("Postgres session", () => {
  it("starts from the seed", async () => {
    expect(await rows("select a from seeded")).toEqual([[7]]);
  });

  it("runs several statements and returns one table per select", async () => {
    const batch = await session.exec("create table t(a int); insert into t values (1),(2); select a from t order by a;");
    expect(batch).toEqual({ results: [{ columns: ["a"], values: [[1], [2]] }], error: null, changes: 2, truncated: false });
  });

  it("counts changed rows once per statement and keeps the changes", async () => {
    const batch = await session.exec("insert into seeded values (8); update seeded set a = a; delete from seeded where a = 8 returning a; select a from seeded");
    expect(batch.changes).toBe(4);
    expect(await rows("select a from seeded")).toEqual([[7]]);
  });

  it("reports the error message and keeps earlier results", async () => {
    const batch = await session.exec("select 1 as x; select * from nope; select 2");
    expect(batch.results).toEqual([{ columns: ["x"], values: [[1]] }]);
    expect(batch.error).toContain('relation "nope" does not exist');
  });

  it("counts nothing that an error rolled back", async () => {
    const batch = await session.exec("create table t(a int); insert into t values (1); select * from nope");
    expect(batch.changes).toBe(0);
    expect((await session.exec("select * from t")).error).toContain('relation "t"');
  });

  it("counts what was committed before an error", async () => {
    const batch = await session.exec("begin; insert into seeded values (8); commit; select * from nope");
    expect(batch.changes).toBe(1);
  });

  it("keeps columns that share a name, and returns no table for an empty query", async () => {
    expect((await session.exec("select 1 as a, 2 as a")).results).toEqual([{ columns: ["a", "a"], values: [[1, 2]] }]);
    expect(await session.exec("   ")).toEqual({ results: [], error: null, changes: 0, truncated: false });
  });

  it("formats Postgres values", async () => {
    const [row] = (await rows(
      `select now()::timestamptz as t, count(*) as c, true as b, '{"a":1}'::jsonb as j, null as n, array[1,2] as arr from (values (1)) v(x)`,
    ))!;
    expect(row![0]).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
    expect(String(row![1])).toBe("1");
    expect(row!.slice(2)).toEqual(["true", '{"a":1}', null, "[1,2]"]);
  });

  it("shows values that have no clean JavaScript form as Postgres writes them", async () => {
    const [row] = (await rows(
      `select 'infinity'::timestamptz, timestamp '2020-01-01 10:00', date '2020-01-01', '\\x01ff'::bytea, array[9007199254740993::int8]`,
    ))!;
    expect(row).toEqual(["infinity", "2020-01-01 10:00:00", "2020-01-01", "\\x01ff", '["9007199254740993"]']);
  });

  it("keeps date, timestamp and bytea arrays as Postgres writes them", async () => {
    const [row] = (await rows(
      `select array[timestamp '2020-01-01 10:00'], array[date '2020-01-01'], array['\\x01ff'::bytea]`,
    ))!;
    expect(row).toEqual(['{"2020-01-01 10:00:00"}', "{2020-01-01}", '{"\\\\x01ff"}']);
  });

  it("runs a query issued during a reset against the new database", async () => {
    const reset = session.reset("create table fresh(a int); insert into fresh values (9);");
    const batch = session.exec("select a from fresh");
    await reset;
    expect(await batch).toMatchObject({ results: [{ columns: ["a"], values: [[9]] }], error: null });
  }, TIMEOUT);

  it("caps rows at 1000 per result", async () => {
    const batch = await session.exec("select generate_series(1, 5000); select 1");
    expect(batch.results.map((r) => r.values.length)).toEqual([1000, 1]);
    expect(batch.truncated).toBe(true);
    expect((await session.exec("select generate_series(1, 1000)")).truncated).toBe(false);
  });

  it("reset rebuilds from the seed, even after create role", async () => {
    expect((await session.exec("create role r1 nologin; create table x(a int);")).error).toBeNull();
    await session.reset("create role r1 nologin;");
    expect((await session.exec("select * from x")).error).toContain('relation "x" does not exist');
    expect(await rows("select count(*) from pg_roles where rolname = 'r1'")).toEqual([[1]]);
  }, TIMEOUT);

  it("refuses COPY FROM STDIN, which would hang or kill Postgres", async () => {
    const batch = await session.exec("copy seeded from stdin;");
    expect(batch.error).toMatch(/STDIN/);
    expect(await rows("select a from seeded")).toEqual([[7]]);
  });

  it("asks for a reset after Postgres crashes, and reset recovers", async () => {
    const crashed = await session.exec("copy seeded from /* sneaky */ stdin");
    expect(crashed.error).toMatch(/Reset/);
    expect((await session.exec("select 1")).error).toMatch(/Reset/);
    await session.reset(SEED);
    expect(await rows("select a from seeded")).toEqual([[7]]);
  }, TIMEOUT);
});

describe("formatCell", () => {
  it("turns each kind of value into something the table can show", () => {
    expect([null, undefined, 3, "x", false, 10n, new Date(0), { a: [1n] }].map(formatCell)).toEqual([
      null, null, 3, "x", "false", "10", "1970-01-01T00:00:00.000Z", '{"a":["1"]}',
    ]);
    expect(formatCell(new Date("nope"))).toBe("Invalid Date");
  });
});

describe("isMissingTable", () => {
  it("spots only an error about a missing table", () => {
    expect(isMissingTable('relation "notes" does not exist')).toBe(true);
    expect(isMissingTable('column "x" of relation "y" does not exist')).toBe(false);
    expect(isMissingTable(null)).toBe(false);
  });
});
