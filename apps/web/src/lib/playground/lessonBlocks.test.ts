// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseDbName, seedFor } from "./databases";
import { makePgSession, type PgSession } from "./pgSession";

const contentRoot = join(__dirname, "../../../../../content");

const files = readdirSync(contentRoot, { recursive: true, encoding: "utf8" })
  .filter((name) => name.endsWith(".mdx"))
  .map((name) => join(contentRoot, name));

/** Every ```sql playground fence in the lessons, with where it came from and the db= it names. */
const blocks = files.flatMap((file) =>
  [...readFileSync(file, "utf8").matchAll(/^[ \t]*```sql[ \t]+([^\r\n]*)\r?\n([\s\S]*?)^[ \t]*```/gm)]
    .filter((m) => /(^|\s)playground(\s|$)/.test(m[1]!))
    .map((m) => ({ file, db: /(?:^|\s)db=(\S+)/.exec(m[1]!)?.[1] ?? "sample", code: m[2]! })),
);

const create = () => PGlite.create();
let session: PgSession;
beforeAll(async () => {
  session = await makePgSession(create, seedFor("sample"));
}, 30_000);
afterAll(() => session.close());

describe("lesson SQL marked for the playground", () => {
  it("exists (lesson 07's books examples)", () => {
    expect(blocks.filter((b) => b.file.includes("07-databases-and-sql-basics")).length).toBeGreaterThanOrEqual(4);
  });

  it("marks at least 30 blocks across the course", () => {
    expect(blocks.length).toBeGreaterThanOrEqual(30);
  });

  // A typo would silently open the sample database.
  it("names only databases the playground has", () => {
    // Every fence, whatever its language or marker: the remark plugin reads db= from any of them.
    const names = files.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/^[ \t]*```[^\r\n]*?\sdb=(\S*)/gm)].map((m) => ({ file, db: m[1]! })),
    );
    expect(names.filter(({ db }) => parseDbName(db) === null)).toEqual([]);
  });

  // The lesson says a new database starts empty.
  it("runs lesson 08's CREATE TABLE on an empty database", () => {
    const create = blocks.filter((b) => b.file.includes("08-connecting-to-a-database") && /create table notes/i.test(b.code));
    expect(create.map((b) => b.db)).toEqual(["empty"]);
  });

  // Names are built here: vitest cuts long $variables short, and the failing lesson must be readable.
  const numbered = blocks.map((block, i) => {
    const n = blocks.slice(0, i + 1).filter((b) => b.file === block.file).length;
    return [`${relative(contentRoot, block.file).replaceAll("\\", "/")} playground block ${n} on ${block.db}`, block] as const;
  });

  it.each(numbered)(
    "%s",
    async (_name, { db, code }) => {
      await session.reset(seedFor(parseDbName(db) ?? "sample"));
      expect({ code, error: (await session.exec(code)).error }).toEqual({ code, error: null });
    },
    30_000,
  );

  it("finds lesson 07's books in the sample", async () => {
    await session.reset(seedFor("sample"));
    const { results } = await session.exec("select title from books order by id");
    expect(results[0]!.values).toEqual([["Pather Panchali"], ["Gitanjali"], ["Lajja"]]);
  }, 30_000);
});
