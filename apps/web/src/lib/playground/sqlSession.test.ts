import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import initSqlJs from "sql.js";
import { beforeAll, describe, expect, it } from "vitest";
import { SAMPLE_SQL } from "./sample";
import { isMissingTable, makeSqlSession, type SqlSession } from "./sqlSession";

const require = createRequire(import.meta.url);
let session: SqlSession;

beforeAll(async () => {
  const wasmBinary = readFileSync(require.resolve("sql.js/dist/sql-wasm.wasm"));
  session = makeSqlSession(await initSqlJs({ wasmBinary: wasmBinary.buffer as ArrayBuffer }), SAMPLE_SQL);
});

const count = (table: string) => session.exec(`select count(*) from ${table}`).results[0].values[0][0];

describe("SQL session", () => {
  it("starts from the sample: 8 users, 12 posts, 15 orders", () => {
    expect([count("users"), count("posts"), count("orders")]).toEqual([8, 12, 15]);
  });

  it("runs a batch and counts the rows it changed", () => {
    const batch = session.exec("insert into users (name, email) values ('acme_ops', 'ops@example.com'); select name from users where id = 9;");
    expect(batch.error).toBeNull();
    expect(batch.changes).toBe(1);
    expect(batch.results).toEqual([{ columns: ["name"], values: [["acme_ops"]] }]);
  });

  it("keeps changes until reset", () => {
    expect(count("users")).toBe(9);
    session.reset();
    expect(count("users")).toBe(8);
  });

  it("keeps the results before an error, and stays usable", () => {
    const batch = session.exec("select 1; selec 2; select 3");
    expect(batch.results).toHaveLength(1);
    expect(batch.error).toMatch(/syntax/);
    expect(count("users")).toBe(8);
  });

  it("reads at most 1000 rows per result", () => {
    const batch = session.exec("with recursive n(i) as (select 1 union all select i + 1 from n where i < 5000) select i from n");
    expect(batch.results[0].values).toHaveLength(1000);
  });

  it("returns no tables for statements without rows", () => {
    expect(session.exec("   ").results).toEqual([]);
    expect(session.exec("update orders set status = status where 0").results).toEqual([]);
  });

  it("counts only rows a batch really changed", () => {
    expect(session.exec("update orders set status = 'paid' where id = 6; create table t (x); pragma user_version;").changes).toBe(1);
    expect(session.exec("create table t2 (x)").changes).toBe(0);
    session.reset();
  });

  it("spots an error about a table the sample doesn't have", () => {
    const error = session.exec("select * from notes").error;
    expect(isMissingTable(error)).toBe(true);
    expect(isMissingTable(session.exec("selec 1").error)).toBe(false);
    expect(isMissingTable(null)).toBe(false);
  });
});
