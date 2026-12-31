// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dbLabel, NOTES_LESSONS, parseDbName, seedFor, type DbName } from "./databases";

const TIMEOUT = 120_000;
const open: PGlite[] = [];
const seeded = async (name: DbName) => {
  const db = await PGlite.create();
  open.push(db);
  await db.exec(seedFor(name));
  return db;
};
const rows = async (db: PGlite, sql: string) => (await db.query<unknown[]>(sql, [], { rowMode: "array" })).rows;
/** The first SQL fence in a lesson that starts with `start`, whatever follows `sql` on the fence line. */
const fence = (lesson: string, start: string) => {
  const dir = lesson.startsWith("07") ? "foundation" : "tracks";
  const text = readFileSync(new URL(`../../../../../content/${dir}/${lesson}/en.mdx`, import.meta.url), "utf8");
  return new RegExp(`\`\`\`sql[^\\n]*\\r?\\n(${start}[\\s\\S]*?)\`\`\``).exec(text)![1]!;
};
const noteColumns = async (db: PGlite) =>
  (await rows(db, "select column_name from information_schema.columns where table_name = 'notes'")).flat();

let sample: PGlite, bookshop: PGlite, notes14: PGlite, notes46: PGlite, notes47: PGlite;
beforeAll(async () => {
  sample = await seeded("sample");
  bookshop = await seeded("bookshop");
  notes14 = await seeded("notes@14");
  notes46 = await seeded("notes@46");
  notes47 = await seeded("notes@47");
}, TIMEOUT);
afterAll(async () => {
  for (const db of open) if (!db.closed) await db.close();
});

describe("parseDbName", () => {
  it("accepts the known names", () => {
    for (const name of ["sample", "bookshop", "empty", "notes@1", "notes@14", "notes@47"]) expect(parseDbName(name)).toBe(name);
  });

  it("returns null for anything else", () => {
    for (const value of ["notes@0", "notes@48", "notes@abc", "notes@014", "notes@14 ", "notes@", "drop", "42", "", undefined, null, 14]) {
      expect(parseDbName(value)).toBeNull();
    }
  });
});

describe("databases", () => {
  it("labels each one", () => {
    expect((["sample", "bookshop", "empty", "notes@9"] as const).map(dbLabel)).toEqual([
      "Sample shop", "Bookshop (lesson 07)", "Empty", "Notes app, lesson 9",
    ]);
  });

  it("lists the lessons where the notes database changes", () => {
    expect(NOTES_LESSONS).toEqual([9, 15, 17, 19, 22, 25, 28, 29, 30, 31, 35, 37, 40, 41, 45, 46, 47]);
    for (let n = 1; n <= 47; n++) {
      const step = NOTES_LESSONS.filter((l) => l <= n).at(-1);
      expect(seedFor(`notes@${n}`)).toBe(step ? seedFor(`notes@${step}`) : "");
    }
  });

  it("every database seeds without error in Postgres", async () => {
    const names: DbName[] = ["sample", "bookshop", "empty"];
    for (let n = 1; n <= 47; n++) names.push(`notes@${n}`);
    // Identical seeds are the same database, so each distinct one is built once.
    for (const seed of new Set(names.map(seedFor))) {
      const db = await PGlite.create();
      await expect(db.exec(seed)).resolves.toBeDefined();
      await db.close();
    }
  }, TIMEOUT);

  it("notes@14 has notes.text and no body; notes@47 has body and no text", async () => {
    const early = await noteColumns(notes14);
    expect(early).toContain("text");
    expect(early).not.toContain("body");
    const late = await noteColumns(notes47);
    expect(late).toContain("body");
    expect(late).not.toContain("text");
  });

  it("adds users.role at lesson 15, with acme_admin as the admin", async () => {
    const column = "select count(*) from information_schema.columns where table_name = 'users' and column_name = 'role'";
    expect(await rows(notes14, column)).toEqual([[0]]);
    const notes15 = await seeded("notes@15");
    expect(await rows(notes15, "select email from users where role = 'admin'")).toEqual([["acme_admin@example.com"]]);
  }, TIMEOUT);

  it("runs lesson 15's ALTER TABLE block on notes@14", async () => {
    const block = fence("15-roles-and-access-control", "-- 003_add_role");
    const db = await seeded("notes@14");
    await db.exec(block);
    expect(await rows(db, "select distinct role from users")).toEqual([["user"]]);
  }, TIMEOUT);

  it("notes@47 has the outbox table and demo notes", async () => {
    expect(await rows(notes47, "select count(*) from outbox")).toEqual([[0]]);
    expect(await rows(notes47, "select count(*), count(body), count(org_id) from notes")).toEqual([[6, 6, 6]]);
  });

  it("notes@46 has orgs Acme and Globex, with each note's author a member of its org", async () => {
    expect(await rows(notes46, "select name from orgs where personal_user_id is null order by name")).toEqual([["Acme"], ["Globex"]]);
    expect(await rows(notes46, "select o.name, count(*) from notes n join orgs o on o.id = n.org_id group by o.name order by o.name")).toEqual([
      ["Acme", 2], ["Globex", 2], ["Personal", 2],
    ]);
    expect(await rows(notes46, "select count(*) from notes n left join memberships m using (user_id, org_id) where m.role is null")).toEqual([[0]]);
    // lesson 46 adds Rafi to Acme itself, so the seed must not have done it already
    expect(
      await rows(notes46, "insert into memberships (user_id, org_id) select u.id, o.id from users u, orgs o where u.email = 'rafi@example.com' and o.name = 'Acme' returning role"),
    ).toEqual([["member"]]);
  });

  it("sample keeps lesson 07's books", async () => {
    expect(await rows(sample, "select title from books order by id")).toEqual([["Pather Panchali"], ["Gitanjali"], ["Lajja"]]);
  });

  it("bookshop runs lesson 07's JOIN", async () => {
    const join = fence("07-databases-and-sql-basics", "SELECT orders\\.id");
    const found = await rows(bookshop, join);
    expect(found).toHaveLength(3);
    expect(found).toEqual(expect.arrayContaining([[1, "Nusrat", "Gitanjali"], [2, "Arif", "Pather Panchali"], [3, "Tania", "Gitanjali"]]));
  });

  it.each([
    ["sample", () => sample, "insert into users (name, email) values ('acme_ops', 'ops@example.com') returning id", 9],
    ["sample", () => sample, "insert into posts (user_id, title) values (1, 'x') returning id", 13],
    ["sample", () => sample, "insert into orders (user_id, total_cents, status, created_at) values (1, 1, 'paid', '2026-06-01') returning id", 16],
    ["sample", () => sample, "insert into books (title, author, year) values ('Devdas', 'Sarat Chandra Chattopadhyay', 1917) returning id", 4],
    ["bookshop", () => bookshop, "insert into books (title, author, year) values ('Devdas', 'Sarat Chandra Chattopadhyay', 1917) returning id", 4],
    ["bookshop", () => bookshop, "insert into orders (book_id, customer) values (1, 'Rafi') returning id", 4],
    ["notes@47", () => notes47, "insert into notes (user_id, body) values (1, 'x') returning id", 7],
  ])("%s fills in the id on insert: %#", async (_, db, sql, id) => {
    expect(await rows(db(), sql)).toEqual([[id]]);
  });
});
