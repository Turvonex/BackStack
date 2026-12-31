import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import initSqlJs from "sql.js";
import { beforeAll, describe, expect, it } from "vitest";
import { SAMPLE_SQL } from "./sample";
import { makeSqlSession, type SqlSession } from "./sqlSession";

const require = createRequire(import.meta.url);
const contentRoot = join(__dirname, "../../../../../content");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith(".mdx") ? [path] : [];
  });
}

/** Every ```sql playground fence in the lessons, with where it came from. */
const blocks = files(contentRoot).flatMap((file) =>
  [...readFileSync(file, "utf8").matchAll(/^```sql[ \t]+[^\n]*\bplayground\b[^\n]*\n([\s\S]*?)^```/gm)].map((m) => ({ file, code: m[1] })),
);

let session: SqlSession;
beforeAll(async () => {
  const wasmBinary = readFileSync(require.resolve("sql.js/dist/sql-wasm.wasm"));
  session = makeSqlSession(await initSqlJs({ wasmBinary: wasmBinary.buffer as ArrayBuffer }), SAMPLE_SQL);
});

describe("lesson SQL marked for the playground", () => {
  it("exists (lesson 07's books examples)", () => {
    expect(blocks.filter((b) => b.file.includes("07-databases-and-sql-basics")).length).toBeGreaterThanOrEqual(4);
  });

  it("runs against the sample database", () => {
    for (const { file, code } of blocks) {
      session.reset();
      expect({ file, code, error: session.exec(code).error }).toEqual({ file, code, error: null });
    }
  });

  it("finds lesson 07's books in the sample", () => {
    session.reset();
    expect(session.exec("select title from books order by id").results[0].values).toEqual([["Pather Panchali"], ["Gitanjali"], ["Lajja"]]);
  });
});
