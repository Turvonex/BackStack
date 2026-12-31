/**
 * Finds a playground database each lesson ```sql block runs on and, with --write, marks the fence
 * with it. Only fence lines change. From apps/web: npx tsx scripts/mark-playground-sql.ts [--write]
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { NOTES_LESSONS, seedFor, type DbName } from "../src/lib/playground/databases";
import { makePgSession } from "../src/lib/playground/pgSession";

/** Blocks that stay unmarked although Postgres might accept them. Keys are "lesson#block". */
const SKIP: Record<string, string> = {
  "guides/roles#2": "updates no row: no database has admin@example.com",
  "guides/sandbox#1": "create database: the playground can't switch to the new database",
  "guides/sessions#2": "updates no row: no database has a session",
  "tracks/08-connecting-to-a-database#2": "shows an SQL injection",
  "tracks/09-designing-your-tables#3": "asks about the learner's own T8 database",
  "tracks/09-designing-your-tables#5": "meant to fail on the foreign key",
  "tracks/09-designing-your-tables#6": "meant to fail on the duplicate email",
  "tracks/10-sign-up-and-passwords#1": "demo hashes aren't argon2",
  "tracks/11-sign-in-and-protecting-routes#1": "the lesson's own session row isn't in the demo data",
  "tracks/15-roles-and-access-control#2": "updates no row: no database has asha@example.com",
  "tracks/47-the-outbox-pattern#2": "the lesson's own outbox event isn't in the demo data",
};

/** Schema files a learner runs on a new database; the usual order would pick the bookshop. */
const FORCE: Record<string, DbName> = {
  "guides/authentication#1": "empty",
  "guides/roles#1": "empty",
  "tracks/08-connecting-to-a-database#1": "empty",
  "tracks/09-designing-your-tables#1": "empty",
};

const contentRoot = fileURLToPath(new URL("../../../content/", import.meta.url));
const write = process.argv.includes("--write");

/** The lesson's own step, then the one before (its own migration is already applied on its step). */
function candidates(file: string): DbName[] {
  const lesson = Number(/^tracks\/(\d+)-/.exec(file)?.[1] ?? 0);
  const before = NOTES_LESSONS.filter((n) => n < lesson).at(-1);
  const own: DbName[] = lesson ? [`notes@${lesson}`] : [];
  if (before) own.push(`notes@${before}`);
  return [...own, "sample", "bookshop", "empty", "notes@47"];
}

const session = await makePgSession(() => PGlite.create(), "");

async function tryOn(db: DbName, code: string): Promise<{ note: string } | { error: string }> {
  await session.reset(seedFor(db)); // every attempt gets a fresh database: a block may leave a transaction open
  // "create table if not exists" on a table the database already has does nothing.
  for (const [, table] of code.matchAll(/create table if not exists (\w+)/gi)) {
    const { results } = await session.exec(`select to_regclass('${table}') is not null`);
    if (results[0]?.values[0]?.[0] === "true") return { error: `table "${table}" is already there` };
  }
  const { results, error, changes } = await session.exec(code);
  if (error) return { error };
  const rows = results.reduce((sum, r) => sum + r.values.length, 0);
  return { note: `rows ${rows}, changed ${changes}` };
}

const files = readdirSync(contentRoot, { recursive: true, encoding: "utf8" })
  .map((name) => name.replaceAll("\\", "/"))
  .filter((name) => name.endsWith(".mdx"))
  .sort();

const counts: Record<string, number> = {};
for (const file of files) {
  const path = join(contentRoot, file);
  const text = readFileSync(path, "utf8");
  const lesson = file.slice(0, file.lastIndexOf("/"));
  // [1] the fence, [2] its info string, [3] the line ending, [4] the code.
  const fences = [...text.matchAll(/^([ \t]*```sql)(?![\w-])([^\r\n]*)(\r?\n)([\s\S]*?)^[ \t]*```/gm)];
  const marks: { at: number; meta: string }[] = [];

  for (const [i, m] of fences.entries()) {
    const key = `${lesson}#${i + 1}`;
    if (/(^|\s)playground(\s|$)/.test(m[2]!)) continue;
    const code = m[4]!;
    let found: DbName | null = null;
    let note = SKIP[key] ?? (code.replace(/--.*|\/\*[\s\S]*?\*\//g, "").trim() ? "" : "only comments");
    if (!note) {
      let first = "";
      for (const db of FORCE[key] ? [FORCE[key]] : candidates(file)) {
        const result = await tryOn(db, code);
        if ("note" in result) {
          found = db;
          note = result.note;
          break;
        }
        first ||= `${db}: ${result.error}`;
      }
      note ||= first;
    }
    console.log(`${key}\t${found ?? "none"}\t${note}`);
    if (!found) continue;
    counts[found] = (counts[found] ?? 0) + 1;
    marks.push({ at: m.index + m[1]!.length + m[2]!.length, meta: found === "sample" ? " playground" : ` playground db=${found}` });
  }

  if (write && marks.length) {
    // Last first, so earlier offsets stay right.
    const marked = marks.reduceRight((out, { at, meta }) => out.slice(0, at) + meta + out.slice(at), text);
    writeFileSync(path, marked);
  }
}
await session.close();
console.log(write ? "\nMarked:" : "\nWould mark (--write to do it):", counts);
