# Playground Postgres and lesson databases Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The playground's SQL tab runs real Postgres (PGlite) against a database the learner picks, and lesson SQL blocks open in the playground with the database they need.

**Architecture:** A PGlite session (`pgSession.ts`) replaces the sql.js session in the playground only. Named databases (`databases.ts`) are seed scripts; the notes app is the course migrations, each tagged with its lesson, applied up to lesson N. Fences say `sql playground db=<name>`; the handoff carries the name; a script marks blocks, and a test runs every marked block against its database in Node.

**Tech Stack:** Next.js 16, React, TypeScript, vitest, `@electric-sql/pglite` 0.6.4.

**Spec:** `docs/superpowers/specs/2026-12-31-playground-postgres-design.md`

## Global Constraints

- PGlite only in the playground's SQL tab. The lesson "Try it" boxes (`lib/tryit/*`, sql.js) do not change.
- PGlite is lazy-loaded when the SQL tab opens and its files are served from our own origin (COEP `require-corp` is on for `/playground`).
- Database names: `sample`, `bookshop`, `empty`, `notes@N` (N = lesson number 1–47). A bare `sql playground` fence means `sample`. Any unknown name falls back to `sample`.
- Fence syntax: ```` ```sql playground db=notes@14 ````.
- Reset and changing database rebuild from nothing. Database changes are not kept between visits; the query text and the chosen database are.
- Blocks that run on no database stay unmarked; nothing is rewritten to make it run.
- Lesson text rules: only "Rafi" as a person's name; example data uses example.com, Acme, Globex.
- Storage key for the chosen database: `bs_playground_db`.
- Full check after each task: `bash /c/Users/RAFI/AppData/Local/Temp/claude/s/251579019377/scratchpad/fullcheck.sh` (typecheck, vitest, API build, web build).

## Review Focus

1. A handoff or saved choice with a bad database name (`notes@999`, `notes@abc`, `drop`) opens `sample` with no error. Tests in Tasks 3 and 4.
2. Postgres values show readably in the results table: timestamps, bigint counts, booleans, json/jsonb objects, null, arrays. Test in Task 2.
3. Reset after lesson 46's `create role notes_reader` succeeds (roles outlive `drop schema`, so reset needs a fresh PGlite instance). Test in Task 2.
4. Run pressed while Postgres is still loading, or the database switched while a query runs, never shows results from the old database. Test in Task 5.
5. A runaway query (`select generate_series(1, 10000000)`) returns at most 1000 rows per result and says it was cut. Test in Task 2.

---

### Task 1: Load PGlite in the browser

**Files:**
- Modify: `apps/web/package.json` (add `@electric-sql/pglite` 0.6.4)
- Create: `apps/web/src/lib/playground/pglite.ts`
- Possibly modify: `apps/web/next.config.ts`, `apps/web/src/lib/csp.ts` and `csp.test.ts`

**Interfaces:**
- Produces: `loadPglite(): Promise<() => Promise<PGlite>>` — loads the wasm and data once, and returns a factory that makes a fresh, empty PGlite instance quickly (pass the cached `wasmModule` and `fsBundle` to `PGlite.create`).

- [ ] **Step 1: Spike.** On `/playground` at :3561, call `loadPglite()` from the SQL tab (temporary button or the console) and run `select version()`. Decide how PGlite's `pglite.wasm` and `pglite.data` reach the browser: Next's handling of `new URL(..., import.meta.url)` if it works under Turbopack, otherwise copy them to `public/pglite/` with a small script run before `dev` and `build` and fetch them there. Ledger the choice as a ruling.
- [ ] **Step 2: Verify.** With the page cross-origin isolated (`crossOriginIsolated === true`), `select version()` returns a PostgreSQL 17 string; no CSP violation in the console (the CSP is report-only; check reports too). If the CSP needs a change, update `csp.test.ts` first and watch it fail.
- [ ] **Step 3: Full check, then commit** `feat(playground): load PGlite in the browser`.

### Task 2: Postgres session

**Files:**
- Create: `apps/web/src/lib/playground/pgSession.ts`, `pgSession.test.ts` (header `// @vitest-environment node`)

**Interfaces:**
- Consumes: `SqlBatch`, `ResultTable` (from `sqlSession.ts` / `lib/tryit/sql.ts`), Task 1's factory.
- Produces:
  - `type PgSession = { exec(sql: string): Promise<SqlBatch>; reset(seed: string): Promise<void>; close(): Promise<void> }`
  - `makePgSession(create: () => Promise<PGlite>, seed: string): Promise<PgSession>` — `reset` closes the instance and makes a new one, then runs the seed.
  - `formatCell(value: unknown): string | number | null` — Date → ISO string, bigint → string, objects/arrays → `JSON.stringify`, booleans → `"true"`/`"false"`, null → null.
  - `isMissingTable(error: string | null): boolean` matching Postgres' `relation "x" does not exist`.
  - `SqlBatch` gains `truncated: boolean`.

- [ ] **Step 1: Write failing tests**, using `() => PGlite.create()` as the factory in Node:
  - `runs several statements and returns one table per select` — `create table t(a int); insert into t values (1),(2); select a from t order by a;` → results `[{columns:["a"], values:[[1],[2]]}]`, error null, changes 2.
  - `reports the error message and keeps earlier results` — `select 1 as x; select * from nope;` → results length 1, error contains `relation "nope" does not exist`.
  - `formats Postgres values` — `select now()::timestamptz as t, count(*) as c, true as b, '{"a":1}'::jsonb as j, null as n, array[1,2] as arr from (values (1)) v(x)` → t matches ISO string, c is `"1"` or `1`, b `"true"`, j `'{"a":1}'`, n null, arr `"[1,2]"`.
  - `caps rows at 1000` — `select generate_series(1, 5000)` → 1000 values, `truncated` true.
  - `reset rebuilds from the seed, even after create role` — exec `create role r1 nologin; create table x(a int);`, `reset("create role r1 nologin;")` → no error; `select * from x` errors.
- [ ] **Step 2: Run** `cd apps/web && npx vitest run src/lib/playground/pgSession.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** with `db.exec(sql)` (one result per statement; `affectedRows` sums into `changes`). On error, keep results of statements that ran before it (run statements one by one only if `exec` cannot give partial results; ledger the choice).
- [ ] **Step 4: Run tests.** Expected: PASS.
- [ ] **Step 5: Full check, commit** `feat(playground): Postgres session`.

### Task 3: Named databases

**Files:**
- Create: `apps/web/src/lib/playground/databases.ts`, `databases.test.ts` (node env), `apps/web/src/lib/playground/notes/migrations.ts`
- Modify: `apps/web/src/lib/playground/sample.ts` (Postgres-valid `SAMPLE_SQL`)

**Interfaces:**
- Produces:
  - `type DbName = "sample" | "bookshop" | "empty" | \`notes@${number}\``
  - `parseDbName(value: unknown): DbName | null` — `notes@N` only for integers 1–47.
  - `seedFor(name: DbName): string`
  - `dbLabel(name: DbName): string` — "Sample shop", "Bookshop (lesson 07)", "Empty", "Notes app, lesson N".
  - `NOTES_LESSONS: number[]` — the lessons where the notes database changes (for the picker).
  - In `notes/migrations.ts`: `MIGRATIONS: { id: string; lesson: number; sql: string }[]`, in order.

- [ ] **Step 1: Copy migrations.** Copy `001`–`021` verbatim from `.superpowers/lesson-work/47-the-outbox-pattern/go/migrations/` into `MIGRATIONS`. Lessons: 001–003 → 9, 004 → 17, 005 → 19, 006 → 22, 007 → 25, 008 → 28, 009 → 29, 010 → 30, 011 → 31, 012 → 35, 013–015 → 37, 016 → 40, 017 → 41, 018 → 45, 019–020 → 46, 021 → 47. Add demo-data steps in the same list: `demo-base` (lesson 9, right after 003: users Rafi, demo@example.com, acme_admin@example.com; six notes using the `text` column) and `demo-orgs` (lesson 46, after 019: orgs Acme and Globex, memberships, `org_id` on the notes). Later migrations carry the demo rows forward (014 copies `text` to `body`).
- [ ] **Step 2: Write failing tests:**
  - `parseDbName` accepts `sample`, `bookshop`, `empty`, `notes@14`; returns null for `notes@0`, `notes@48`, `notes@abc`, `drop`, `42`, undefined.
  - `every database seeds without error in Postgres` — sample, bookshop, empty, and `notes@N` for every N in 1–47.
  - `notes@14 has notes.text and no body; notes@47 has body and no text` (query `information_schema.columns`).
  - `notes@47 has the outbox table and demo notes`; `notes@46 has orgs Acme and Globex`.
  - `sample keeps lesson 07's books` — `select title from books order by id` → Pather Panchali, Gitanjali, Lajja.
  - `bookshop runs lesson 07's JOIN` — the JOIN block from `content/foundation/07-databases-and-sql-basics/en.mdx` returns rows.
- [ ] **Step 3: Run** `npx vitest run src/lib/playground/databases.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement.** `notes@N` = every `MIGRATIONS` entry with `lesson <= N`, joined. Bookshop = lesson 07's `books` and `orders(id, book_id, customer)` tables and rows, as the lesson defines them. Make `SAMPLE_SQL` Postgres-valid if it is not (types, `autoincrement`).
- [ ] **Step 5: Run tests.** Expected: PASS.
- [ ] **Step 6: Full check, commit** `feat(playground): sample, bookshop, notes and empty databases`.

### Task 4: Fences and handoff carry the database

**Files:**
- Modify: `apps/web/src/lib/remarkPlayground.ts` (+ test), `components/lesson/CodeBlock.tsx`, `components/lesson/OpenInPlayground.tsx`, `lib/playground/storage.ts` (+ test)

**Interfaces:**
- Consumes: `DbName`, `parseDbName`.
- Produces:
  - `data-playground` holds the database name (`"sample"` when the fence has no `db=`).
  - `Handoff = { tab: PlaygroundTab; code: string; db?: DbName }`; `takeHandoff` drops a bad `db` (keeps tab and code, db undefined).
  - `OpenInPlayground({ tab, code, db })`.
  - `readDb(store: Store): DbName` (default `sample`, bad values → `sample`), `saveDb(store: Store, name: DbName): void` on key `bs_playground_db`.

- [ ] **Step 1: Failing tests:** remark sets `data-playground="notes@14"` for `sql playground db=notes@14` and `"sample"` for `sql playground`; handoff round-trips `db`; `takeHandoff` with `db: "notes@999"` returns `{tab, code}` and no db; `readDb` returns `sample` for missing, `"drop"`, and `"notes@abc"`.
- [ ] **Step 2: Run** the remark and storage tests. Expected: FAIL.
- [ ] **Step 3: Implement.** CodeBlock reads `data-playground` and passes it as `db` (only for the sql tab).
- [ ] **Step 4: Run tests.** Expected: PASS.
- [ ] **Step 5: Full check, commit** `feat(playground): lesson blocks name their database`.

### Task 5: SQL tab on Postgres with a database picker

**Files:**
- Modify: `apps/web/src/components/playground/SqlTab.tsx`, `Playground.tsx`, `ResultTables.tsx` (truncated note), `apps/web/messages/en.json`, the playground component test
- Delete (if nothing else imports them): `lib/playground/sqlSession.ts` and its test (`SqlBatch`/`ResultTable` types move to `pgSession.ts`)

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces: none for later tasks.

- [ ] **Step 1: Failing component tests** (mock the session with a fake `PgSession`):
  - The picker lists Sample shop, Bookshop (lesson 07), Empty, and each `NOTES_LESSONS` entry as "Notes app, lesson N".
  - A handoff with `db: "notes@14"` selects it; one without db keeps the saved choice.
  - Changing the database calls `reset(seedFor(new))`, saves it, and clears the old results.
  - Run is disabled with the text "Starting Postgres…" until the session is ready.
  - A query started before a database switch does not show its results after the switch (resolve the fake's promise late).
  - A truncated result shows "Showing the first 1000 rows."
- [ ] **Step 2: Run** the playground component test. Expected: FAIL.
- [ ] **Step 3: Implement.** Keep the existing Starter, restore and missing-table hint behaviour. Messages: `playground.sql.database` ("Database"), `playground.sql.starting` ("Starting Postgres…"), `playground.sql.truncated` ("Showing the first 1000 rows."), and the four label strings. Update `STARTER_SQL`'s comment if it names the engine.
- [ ] **Step 4: Run tests.** Expected: PASS.
- [ ] **Step 5: Full check, commit** `feat(playground): Postgres SQL tab with a database picker`.

### Task 6: Mark lesson SQL and test every marked block

**Files:**
- Create: `apps/web/scripts/mark-playground-sql.ts`
- Modify: `apps/web/src/lib/playground/lessonBlocks.test.ts`, lesson `.mdx` files under `content/` (fence info strings only)

**Interfaces:**
- Consumes: `parseDbName`, `seedFor`, `makePgSession`.

- [ ] **Step 1: Rewrite the test first** (node env): for every ```` ```sql ```` fence whose info string contains `playground`, read `db=` (default `sample`), build that database in PGlite, run the block, expect error null. Keep the "lesson 07 has at least 4 marked blocks" check. Add `marks at least 30 blocks across the course`. Run it. Expected: FAIL on the 30-block count (lesson 07 blocks still pass on sample).
- [ ] **Step 2: Write the script.** For each SQL fence in `content/**/*.mdx` with no `playground` marker: try, in order, `notes@<its lesson number>` (track lessons only, from the folder name), `sample`, `bookshop`, `empty`, `notes@47`; take the first that runs with no error. `--write` adds `playground db=<name>` to the fence (`playground` alone for sample); without it, print a table: file, block number, database or "none" and the first error. Run with `npx tsx scripts/mark-playground-sql.ts`.
- [ ] **Step 3: Run without `--write`.** Read the table. For blocks marked `notes@N` with N earlier than their lesson, or a block that "runs" only because it is a no-op, ledger a ruling. Then run with `--write`.
- [ ] **Step 4: Run the test.** Expected: PASS. Record the marked count and the list of "none" blocks for the PR.
- [ ] **Step 5: Full check, commit** `feat(playground): open most lesson SQL in the playground`.

### Task 7: Check it in the browser

- [ ] **Step 1:** Local web on :3561 (API on :4561 with the local `DATABASE_URL`), signed in with the local test account from the scratchpad file. On a track lesson with a `notes@N` block, click "Open in playground": the SQL tab opens with that database picked and the block runs. Same for lesson 07's JOIN (bookshop).
- [ ] **Step 2:** Switch databases, Reset, reload: query and database choice return. Light theme and 375 px width have no overflow. Keyboard: Tab reaches the picker and Run.
- [ ] **Step 3:** Network tab: the PGlite files load only when the SQL tab opens, from our origin. Record their size for the PR.
