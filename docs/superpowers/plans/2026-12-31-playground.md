# Playground Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `/playground` page with a SQL tab (sql.js), a Node tab (WebContainers) and a Go/Rust tab, plus "Open in playground" on lesson SQL/JS code blocks.

**Architecture:**
- `/playground` is a public route in the `(site)` group. A client component switches between tabs, and each tab's engine is loaded with a dynamic import.
- Cross-origin isolation headers go on that route only, through `next.config.ts`.
- Pure logic lives in `apps/web/src/lib/playground/*` and is unit-tested. The browser-only pieces are checked in the browser.

**Tech Stack:** Next.js 16, React 19, Tailwind v4, sql.js 1.17 (already used), `@webcontainer/api`, `@xterm/xterm` + `@xterm/addon-fit`, and Vitest.

**Spec:** `docs/superpowers/specs/2026-12-31-playground-design.md`

## Global Constraints

- The isolation headers are `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. They are sent for `/playground` only.
- Every link to `/playground` is a full document load: `<a href>`, never `next/link`.
- Storage keys:
  - `bs_playground_sql` holds the query text (string).
  - `bs_playground_node` holds the Node files (JSON `{"server.js": string}`).
  - `bs_playground_handoff` (sessionStorage) holds the code from a lesson (JSON `{tab:"sql"|"node", code:string}`).
- Results are capped at 1000 rows per result set.
- No account is needed and nothing is sent to our API.
- Keep the dark, minimal look. Use the existing tokens (`bg`, `surface`, `border`, `muted`, `fg`) and the `Button` component.
- All user-facing text goes in the `en` i18n catalog under `playground.*`.
- Ports 3561 and 4561 are for local checks.

## Review Focus

1. A soft navigation to `/playground` from another page: the page must show the "reload to start Node" note, not hang.
2. Safari or Firefox, or a failed WebContainer boot: SQL and Go/Rust still work, and the Node tab explains itself.
3. A SQL statement that errors in the middle of a batch: the results so far plus the error are shown, and the session database stays usable.
4. A request-box body that isn't valid JSON, or a server that isn't running yet: a readable error, not a frozen box.
5. Corrupt localStorage values: they fall back to the starter content.

---

### Task 1: Route headers and CSP

**Files:**
- Modify: `apps/web/next.config.ts`
- Modify: `apps/web/src/lib/csp.ts`
- Test: `apps/web/src/lib/csp.test.ts`
- Test: `apps/web/src/lib/playground/headers.test.ts` (new)

**Interfaces:**
- Produces: `PLAYGROUND_HEADERS: {key:string,value:string}[]`, exported from `apps/web/src/lib/playground/headers.ts`.
- Produces: `headersConfig(security, playground)`, returning the array that `next.config` `headers()` returns.

- [ ] Test (RED): `headersConfig` returns the security headers for `/:path*` and `PLAYGROUND_HEADERS` for `/playground`. Both COOP and COEP values must be exact.
- [ ] Test (RED): `buildCsp` output contains `https://*.webcontainer-api.io` in `frame-src` and `connect-src`, and `https://*.stackblitz.com https://*.staticblitz.com` in `connect-src`.
- [ ] Implement both, and wire `headers()` to `headersConfig`.
- [ ] Run `npx vitest run apps/web/src/lib/csp.test.ts apps/web/src/lib/playground` → PASS.
- [ ] Commit: `feat(playground): isolation headers on /playground and WebContainer origins in the CSP`.

### Task 2: SQL session engine

**Files:**
- Create: `apps/web/src/lib/playground/sqlSession.ts`
- Create: `apps/web/src/lib/playground/sample.sql`
- Create: `apps/web/src/lib/playground/sample.ts` (exports the SQL as a string)
- Test: `apps/web/src/lib/playground/sqlSession.test.ts` (uses the real sql.js from node_modules, as `tryit/sql.test.ts` does)

**Interfaces:**
- Produces:
  ```ts
  type SqlBatch = { results: ResultTable[]; error: string | null; changes: number };
  type SqlSession = { exec(sql: string): SqlBatch; reset(): void; close(): void };
  ```
- Produces: `makeSqlSession(SQL: SqlJsStatic, seed: string): SqlSession`.
- Produces: `loadSqlSession(): Promise<SqlSession>`, which reuses `/sql/sql-wasm.wasm` the same way `tryit/sqlEngine.ts` does.
- `ResultTable` comes from `tryit/sql.ts`.

The sample database:
- `users(id, name, email, created_at)`: 8 rows. Names are Rafi plus non-person handles, and emails use example.com.
- `posts(id, user_id, title, published)`: 12 rows.
- `orders(id, user_id, total_cents, status, created_at)`: 15 rows.

- [ ] Tests (RED):
  - `select count(*) from users` returns 8.
  - A batch with `insert ...; select ...` returns 1 result, and `changes` is 1.
  - An insert persists until `reset()`, after which the count is back to 8.
  - In the batch `select 1; selec 2; select 3`: `results` has length 1 and `error` contains "syntax". The session still works afterwards.
  - A recursive CTE producing 5000 rows is capped at 1000.
- [ ] Implement: iterate with `db.iterateStatements`, so an error keeps the earlier results.
- [ ] Run → PASS. Commit: `feat(playground): SQL session with a sample database`.

### Task 3: Storage and handoff helpers

**Files:**
- Create: `apps/web/src/lib/playground/storage.ts`
- Test: `apps/web/src/lib/playground/storage.test.ts`

**Interfaces:**
- Produces:
  - `STARTER_SQL: string`
  - `STARTER_SERVER: string`, an Express app with `GET /` → `{message:"hello"}`, `GET /notes` and `POST /notes`, in memory.
  - `readSql(store)` and `saveSql(store, text)`
  - `readNodeFiles(store): {"server.js": string}` and `saveNodeFiles(store, files)`
  - `writeHandoff(store, {tab, code})`
  - `takeHandoff(store): {tab, code} | null`, which reads the handoff and removes it.
- `store` is a `Pick<Storage,"getItem"|"setItem"|"removeItem">`.

- [ ] Tests (RED):
  - Defaults are the starters.
  - A round trip returns what was saved.
  - Corrupt JSON or a wrong shape falls back to the starter.
  - `takeHandoff` returns the handoff once, then null.
  - A handoff with an unknown tab gives null.
  - Code over 100 000 characters is refused, giving null.
- [ ] Implement → PASS. Commit: `feat(playground): saved work and lesson handoff`.

### Task 4: Request script for the Node tab

**Files:**
- Create: `apps/web/src/lib/playground/request.ts`
- Test: `apps/web/src/lib/playground/request.test.ts`

**Interfaces:**
- Produces: `buildRequestScript({method, path, body}): {ok:true, script:string} | {ok:false, error:string}`. The script is passed to `node -e`. It fetches `http://localhost:3000<path>` and prints one line, `JSON.stringify({status, headers:{"content-type"}, body})`. On a connection error it prints `{error}`.
- Produces: `parseRequestOutput(text): {status:number, contentType:string|null, body:string} | {error:string}`.

- [ ] Tests (RED):
  - A path without a leading `/` gets one.
  - A method outside GET, POST, PUT, PATCH and DELETE is an error.
  - A body that isn't valid JSON on POST is an error naming JSON.
  - A GET drops its body.
  - The script string, when `eval`-checked with `new Function`, parses.
  - Running the script with Node against a tiny `http` server in the test gives a status of 200 and the body (`child_process.execFileSync(process.execPath, ["-e", script])`, after first replacing the port with the test server's port).
  - `parseRequestOutput` on garbage gives `{error}`.
- [ ] Implement → PASS. Commit: `feat(playground): request box script`.

### Task 5: Page, tabs, SQL tab and Go/Rust tab

**Files:**
- Create: `apps/web/src/app/(site)/playground/page.tsx` (server component: metadata, reads `lang`, renders `<Playground lang initialTab>`)
- Create: `apps/web/src/components/playground/Playground.tsx` (client: tabs, takes the handoff on mount)
- Create: `apps/web/src/components/playground/SqlTab.tsx`
- Create: `apps/web/src/components/playground/LocalTab.tsx`
- Create: `apps/web/src/components/playground/ResultTables.tsx`
- Modify: `apps/web/src/lib/i18n` en catalog (`playground.*` keys)
- Test: `apps/web/src/components/playground/playground.test.tsx`

**Interfaces:**
- Consumes: Tasks 2 and 3.
- `initialTab` is `"sql" | "node" | "local"`, from `?tab=`, with `"sql"` as the default.

What the tabs do:
- **SQL tab:** a textarea; Run (Ctrl/Cmd+Enter); Reset (restores the sample database, keeps the text); Starter (restores the starter text); the results, the error and "N rows changed".
- **Go/Rust tab:** the Go commands (`go mod init notes`, `go run .`) and the Rust commands (`cargo new notes`, `cargo run`), plus Docker one-liners, each with the copy button. It links to the Go and Rust setup lessons.

- [ ] Tests (RED, server-render and jsdom like the existing component tests):
  - The page renders three tab buttons with the role `tab`.
  - `?tab=local` selects the Go/Rust tab.
  - ResultTables renders headers and cells, and shows NULL for null values.
  - A handoff for sql puts its code in the SQL textarea.
- [ ] Implement. The SQL engine is loaded on first open with a dynamic import, and a loading state shows meanwhile.
- [ ] Run → PASS. Commit: `feat(playground): page with SQL and Go/Rust tabs`.

### Task 6: Node tab

**Files:**
- Modify: `apps/web/package.json` (add `@webcontainer/api`, `@xterm/xterm` and `@xterm/addon-fit`, at the spike's versions or newer)
- Create: `apps/web/src/components/playground/NodeTab.tsx`
- Create: `apps/web/src/lib/playground/node.ts`, which wraps the boot: `bootNode(term, files)`, then mount, `npm install`, and `node --watch server.js`. It exposes `writeServer(code)`, `runRequest(req)` and `teardown()`. The boot is memoised and runs once per page.
- Test: `apps/web/src/components/playground/playground.test.tsx` (status logic only)

**Interfaces:**
- Consumes: Tasks 3 and 4.
- Produces: `nodeSupport(win): "ok" | "not-isolated" | "unsupported"`, a pure function that reads `crossOriginIsolated` and `SharedArrayBuffer`. It is unit-tested.

What the tab does:
- It has: the editor; Save & restart (writes the file, and `--watch` restarts the server); Starter; the terminal (xterm, fitted); and the request box (method select, path, body, Send). Status and body show below.
- When `not-isolated`, it shows a note with a button that does `location.reload()`.
- When `unsupported` or the boot fails, it shows a note recommending Chrome or Edge, and the other tabs still work.

- [ ] Test (RED): `nodeSupport` covers the three cases.
- [ ] Implement → PASS. Run the typecheck and the web build.
- [ ] Browser check on :3561, a full load of `/playground?tab=node`:
  - The boot finishes and the terminal shows the server listening.
  - A request to `GET /` returns 200 `{"message":"hello"}`.
  - Editing the route and saving changes the next response.
  - A soft navigation shows the reload note.
- [ ] Commit: `feat(playground): Node tab running in WebContainers`.

### Task 7: Links and "Open in playground"

**Files:**
- Modify: `apps/web/src/components/shell/SiteMenubar.tsx` (a Playground item under Lab, as a plain `<a>`)
- Modify: `apps/web/src/components/sidebar/Sidebar.tsx` (a Playground link after Lab; plain anchor, same styling)
- Modify: `apps/web/src/components/sidebar/parts.tsx` (a `playground` icon)
- Modify: `apps/web/src/components/lesson/CodeBlock.tsx`
- Create: `apps/web/src/components/lesson/OpenInPlayground.tsx` (client: writes the handoff, then `location.assign`)
- Tests:
  - `SiteMenubar.test.tsx` and `sidebar.test.tsx`: an `href="/playground"` link that isn't a Next link (no prefetch).
  - `lesson.test.tsx`: a `language-sql` block and a `language-js` block show the button; `language-ts`, `go` and `bash` blocks don't.

- [ ] Tests (RED) → implement → PASS. Also run the full vitest.
- [ ] Commit: `feat(playground): links and Open in playground on lesson code`.

### Final checks

- [ ] Run the full check: typecheck, vitest, the API build and the web build, all green.
- [ ] Browser pass on :3561:
  - All three tabs work in dark and light themes.
  - At 375 px there is no page overflow.
  - "Open in playground" from a SQL lesson block and from a JS-track block lands in the right tab with the code.
  - Other pages have no COOP/COEP headers (check with curl -I).
