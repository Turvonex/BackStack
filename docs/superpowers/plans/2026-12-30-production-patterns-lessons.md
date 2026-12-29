# Production Patterns Lessons (40–47) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Section 9 "Production patterns" to the track: eight new lessons (40–47), each written for Node, Python, Go and Rust, with every program built and run before it ships.

**Architecture:**
- Lessons are `content/tracks/<slug>/en.mdx` files with the same frontmatter, `<Code node|python|go|rust>` runs and `<Only x>` notes as lessons 04–39. The site and API pick up new lesson files on their own. Only the section limit (8) and the section names need code.
- Each lesson continues the learner's lesson-39 project: users, hashed session tokens (T11), roles (T15), `notes(body)` (T37), Redis (T20), the Redis-list worker (T23), webhooks (T25), and migrations numbered up to `015_notes_drop_text.sql`.
- Code is checked in scratch copies of that project under `.superpowers/lesson-work/` (git-ignored). Go and Rust run in Docker. Node and Python run locally.

**Tech Stack:** MDX content, Zod (`packages/shared`), Vitest. Learner stacks: Node (Express 5, `pg`, zod, tsx; the JavaScript twin is generated from the TypeScript), Python 3.12 (FastAPI, psycopg, uvicorn), Go 1.26 (`net/http`, `pgx`), Rust (Axum/Tokio, sqlx, serde).

**Spec:** `docs/superpowers/specs/2026-12-25-go-and-rust-tracks-design.md` ("Eight new lessons", "New lessons that touch outside services", "Calls left to the builder"). The owner approved the order and the section name on 2026-12-30.

## Global Constraints

- **Order and slugs (approved):** 40 `40-sessions-vs-tokens`, 41 `41-soft-delete-and-audit-logs`, 42 `42-http-caching-with-etags`, 43 `43-scheduled-jobs`, 44 `44-sending-email`, 45 `45-taking-payments-with-stripe`, 46 `46-multi-tenant-apps`, 47 `47-the-outbox-pattern`. All have `section: 9`.
- **Section 9 name:** `"track.section9": "Production patterns"`.
- **Lean format (owner's rule):** "Let's not add unnecessary words. We can at most give step by step guide and terminal commands." Each lesson has `**Goal:**` in one line, `## Steps` with numbered `### n.` steps that are each a command or a short code block plus one or two sentences, `## Check it works` (curl and its exact output), an optional short `## Going further`, `## Try it`, and 2–3 quiz questions in the frontmatter (`q`, `options`, `answer`, `why`). `estimatedMinutes` is 15–25.
- **Same lesson, same output:** every `Check it works` block is shared. All four languages give the same status codes, JSON field names and order, error messages, and `[]` for empty lists.
- **Code order:** a code step is a run of `<Code node>`, `<Code python>`, `<Code go>`, `<Code rust>`, with only blank lines between them. All four are required (order ≥ 4). Shared commands (curl, docker, SQL files) sit outside `<Code>`.
- **Names:** "Rafi" is the only person's name allowed. Example data uses `demo@example.com`, `"demo"`, `"Acme"` / `"Globex"` for companies.
- **Migrations** continue at `016_…sql`, one per lesson that changes the schema, and are applied the T19 way.
- **Outside services:** email goes to Mailpit (`docker run -d --rm --name bs-mailpit -p 1025:1025 -p 8025:8025 axllent/mailpit`), with no provider and no domain. Stripe uses the learner's own test keys (`sk_test_…`). Verification runs against `stripe/stripe-mock` (`-p 12111:12111`) and a locally signed webhook. No real keys are used anywhere.
- **Verification environment:** Go `golang:1.26-alpine`, Rust `rust:1-slim` with `-v bs-cargo-registry:/usr/local/cargo/registry -v bs-cargo-target:/work/target`. Local Postgres `backstack_postgres:5432`, Redis `bs-go-redis` on 6390, both reached at `host.docker.internal`. Node 22 and Python 3.12 run locally in a venv inside the scratch folder. Never use ports 3000 or 4000: use 3561 and 4561 when a server must be reachable. Stop only containers you start.
- **Versions:** the newest release of each library at the time of writing, pinned in the install commands (`npm i x@a.b`, `pip install x==a.b`, `go get x@va.b`, `cargo add x@a.b`).
- **Git:** commit by path, never `git add -A`. One commit per lesson, `content: <lesson title>`. Every commit ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. The owner's uncommitted line-ending edits stay uncommitted. Pushing or opening a PR needs the owner's go-ahead at each checkpoint.

## Review Focus

1. **Pasting a snippet into the lesson-39 project fails** (wrong import, a name no earlier lesson defines, a missing install). Expected: it builds as pasted. Pinned by each lesson task's Step 3, which builds every language from the T39 baseline (Task 2).
2. **A refresh token is used twice** (stolen and replayed). Expected: the second use answers 401 and revokes that token's whole family. Pinned by Lesson 40's check.
3. **A soft-deleted note still leaks** through `GET /notes/:id`, search (T28), the cache (T20) or the ETag (T42). Expected: 404 everywhere. Pinned by Lesson 41's check, plus Lesson 42's check after a delete.
4. **Two API copies run the cron job at once** (T38's two copies). Expected: it runs once per tick. Pinned by Lesson 43's lock step, verified by starting two copies.
5. **The Stripe webhook arrives twice or out of order.** Expected: a credit is added once (T25's `processed_events`). Pinned by Lesson 45's check, which replays the same event.

---

### Task 1: Section 9 in the schema, labels and checker

**Files:**
- Modify: `packages/shared/src/track.ts` (section union gains `9`), `packages/shared/src/track.test.ts`
- Modify: `apps/web/src/lib/trackCourse.ts` (`SECTION_KEYS` gains `9: "track.section9"`), `apps/web/src/messages/en.json`
- Modify: `apps/web/src/lib/tracks.test.ts` (the "invalid frontmatter" fixture uses `section: 9`; change it to `10`)
- Test: `apps/web/src/components/track/track.test.tsx`

**Interfaces:**
- Produces: `section: 1 | … | 9` in `trackLessonMetaSchema`; `SECTION_KEYS[9] === "track.section9"`; `en["track.section9"] === "Production patterns"`.

- [ ] **Step 1: Write the failing tests:** `track.test.ts` accepts `section: 9` and rejects `10`. `track.test.tsx`: `TrackSections` with one lesson in section 9 renders `"Section 9 · Production patterns"`. In `tracks.test.ts`, change the broken-frontmatter fixture to `section: 10`.
- [ ] **Step 2: Run** `npx vitest run packages/shared/src/track.test.ts apps/web/src/components/track/track.test.tsx apps/web/src/lib/tracks.test.ts`. Expected: FAIL on the section 9 cases only.
- [ ] **Step 3: Implement** the three edits.
- [ ] **Step 4: Run** the same tests and `npx tsc --noEmit` in `apps/web` and `apps/api`. Expected: PASS, 0 errors.
- [ ] **Step 5: Commit** `feat: track section 9, Production patterns`.

### Task 2: Lesson-39 baseline projects for checking

**Files:** `.superpowers/lesson-work/_base/{node,python,go,rust}/` (git-ignored, not committed).

- [ ] **Step 1:** Copy `.superpowers/go-work/39-event-driven-design` to `_base/go` and `.superpowers/rust-work/39-final` to `_base/rust`. Run `go build ./...` and `cargo build` in Docker. Expected: both build.
- [ ] **Step 2:** Rebuild the Node and Python T39 projects from the lesson text (08 → 39, applying each step's code in order) into `_base/node` and `_base/python`. Use the Go project's `migrations/` as the schema reference. Install, run migrations against a fresh local database `bs_lessons`, and start each one on 4561.
- [ ] **Step 3:** Run against each baseline: sign up, log in, `POST /notes`, `GET /notes`. Expected: identical outputs in all four. Record any lesson step that could not be rebuilt in the ledger as `Task 2: unverified: <what>`.

### Tasks 3–10: one lesson each

Every lesson task has the same five steps. The table gives each lesson's content decisions.

**Files per task:** Create `content/tracks/<slug>/en.mdx`. Modify `apps/web/src/lib/tracks.test.ts` (`SECTION_9` list). Scratch work goes in `.superpowers/lesson-work/<slug>/<lang>/`, copied from the previous lesson's end state (Lesson 40 copies from `_base`).

**Interfaces:** in `tracks.test.ts`, `const SECTION_9 = [...]`, plus the test "Section 9 lessons exist in order, in section 9", which expects each listed slug to exist with its order and `section === 9`. Each task appends its slug.

- [ ] **Step 1: Append** the slug to `SECTION_9`. Run `npx vitest run apps/web/src/lib/tracks.test.ts`. Expected: FAIL, naming the missing slug.
- [ ] **Step 2: Write** `en.mdx` from the table row, in the lean format. Each code step gets four `<Code>` blocks, and each language uses the library named in the row.
- [ ] **Step 3: Verify the code in all four languages.** Apply the lesson to the scratch copy, then build: `npx tsc --noEmit` (Node), `python -m py_compile` and the app starting (Python), `go vet ./... && go build ./...` (Go), `cargo build && cargo clippy -- -D warnings` (Rust). Start each server on 4561. Run every `Check it works` command and the row's extra check. Expected: byte-identical output to the lesson in all four. Fix the lesson until it matches.
- [ ] **Step 4: Run** `npx vitest run apps/web/src/lib/tracks.test.ts apps/web/src/lib/content.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `content: <lesson title>`, by path (the lesson file and `tracks.test.ts`).

| Task | Lesson | What the learner builds | Migration | Libraries (node / python / go / rust) | Extra check | Quiz topics |
|---|---|---|---|---|---|---|
| 3 | **40 Sessions vs tokens** | Keep T11 sessions for the browser. Add `POST /v2/token`: a 15-minute JWT access token (HS256, `sub`, `exp`) plus a 30-day refresh token, random and stored hashed in `refresh_tokens(id, user_id, family_id, token_hash, used_at, expires_at)`. `POST /v2/token/refresh` rotates the token. Reusing an already-used token revokes the family (401 `{"error":"Refresh token reused"}`). `POST /v2/logout` revokes the family. | `016_refresh_tokens.sql` | `jose` / `PyJWT` / `golang-jwt/jwt/v5` / `jsonwebtoken` | Refresh once (200), reuse the old token (401), then the new token is also rejected (401). | When a JWT beats a session lookup; why the refresh token is stored hashed; what reuse detection catches. |
| 4 | **41 Soft delete and audit logs** | `deleted_at timestamptz` on notes. `DELETE /notes/:id` sets it. Every read filters `deleted_at is null`, including search and the cache key purge. `POST /notes/:id/restore` works within 30 days. `audit_log(id, user_id, action, entity, entity_id, at, details jsonb)` gets a row on create, update, delete and restore. `GET /admin/audit?limit=` is admin-only (T15). | `017_soft_delete_and_audit.sql` | plain SQL in all four | Delete, then GET (404), search (no hit), restore (200), and the audit list in order. | Soft vs hard delete and storage law (erasure still needs a hard delete); why the audit table is append-only. |
| 5 | **42 HTTP caching with ETags** | `GET /notes/:id` sends `ETag: "<sha256 of the JSON, first 16 hex>"` and `Cache-Control: private, no-cache`. `If-None-Match` answers 304 with no body. `PATCH` with `If-Match` answers 412 `{"error":"Note changed"}` when stale. | none | `crypto` / `hashlib` / `crypto/sha256` / `sha2` | 200, then a repeat with `If-None-Match` (304, empty), then a stale `If-Match` PATCH (412). | 304 vs a Redis cache hit; `no-cache` vs `no-store`; lost updates and 412. |
| 6 | **43 Scheduled jobs** | A job runs inside the worker process (T23) every minute in the lesson (hourly in production). It hard-deletes notes soft-deleted over 30 days ago (T41) and logs `purged N notes`. A Redis lock (`SET purge:lock <id> NX EX 55`) makes it run once when two copies start. | none | `node-cron` / `APScheduler` / `robfig/cron/v3` / `tokio-cron-scheduler` | Backdate one note's `deleted_at`, start two worker copies, and see `purged 1 notes` exactly once. | Why not cron on each server; what the lock's expiry protects against; cron syntax `0 * * * *`. |
| 7 | **44 Sending email** | Start Mailpit. A `sendEmail(to, subject, text)` uses SMTP from `SMTP_HOST`, `SMTP_PORT` and `MAIL_FROM` config. The T17 reset email is sent through the T23 queue, not in the request. Open `http://localhost:8025`. A `Going further` box names switching to a real provider (Brevo, Postmark) by changing the SMTP config, plus SPF/DKIM in one line each. | none | `nodemailer` / `smtplib` (stdlib) / `net/smtp` (stdlib) / `lettre` | Request a reset, then `curl -s localhost:8025/api/v1/messages` shows one message to `demo@example.com` with the reset subject. | Why the email goes through the queue; why the reset answer is the same for unknown emails (T17); what SPF/DKIM do. |
| 8 | **45 Taking payments with Stripe** | Buy credits (T29). `POST /v2/checkout` creates a Checkout Session (`mode: payment`, 100 credits, `client_reference_id` = user id, an idempotency key from T31) and returns `{"url": ...}`. `POST /webhooks/stripe` checks `Stripe-Signature` with the official helper, handles `checkout.session.completed` once (T25 `processed_events`), and adds credits in a transaction. Uses the learner's own test keys and the Stripe CLI `stripe listen --forward-to`. | `018_payments.sql` (`payments(id, user_id, stripe_session_id unique, credits, created_at)`) | `stripe` / `stripe` / `stripe-go` (newest major) / `async-stripe` | Against stripe-mock: checkout returns a URL. A locally signed `checkout.session.completed` adds 100 credits; the same event again adds nothing. | Why credits are added in the webhook, not the success page; why the signature needs the raw body; test vs live keys. |
| 9 | **46 Multi-tenant apps** | `orgs(id, name)` and `memberships(user_id, org_id, role)`. Notes gain `org_id`. An `X-Org-Id` header is checked against memberships (403 `{"error":"Not a member"}`), and every query is scoped by `org_id`. `POST /orgs` makes you the owner. A short step adds Postgres row-level security as the safety net: `set_config('app.org_id', …)` per request. | `019_orgs.sql` (backfills a personal org per user) | plain SQL in all four | A user in Acme cannot read Globex notes (403 without membership, 404 for another org's note id). | Shared table vs schema per tenant; why every query needs the org filter; what RLS adds. |
| 10 | **47 The outbox pattern** | `outbox(id, topic, payload jsonb, created_at, sent_at)`. `POST /notes` inserts the note and an outbox row in one transaction (T29). The worker polls `select … for update skip locked limit 50` every second, publishes to Redis (T39), and sets `sent_at`. Replaces T39's direct publish. | `020_outbox.sql` | plain SQL in all four | Stop Redis, create a note (201), start Redis, and the event still reaches the socket. `select count(*) from outbox where sent_at is null` returns `0`. | The dual-write problem; why `skip locked`; at-least-once delivery and consumer idempotency. |

**PR checkpoint 1** after Task 6 (Task 1 plus lessons 40–43). **PR checkpoint 2** after Task 10 (lessons 44–47). At each checkpoint, run the full check script and a browser pass on a spare port: `/learn` shows "Section 9 · Production patterns", and each new lesson renders in all four tracks, in dark, light and phone views. Ask the owner before pushing.

## Done means

Each PR description lists what each lesson teaches, how the code was verified (the Docker and local runs, with stripe-mock and Mailpit), and anything left unverified by name (for example, a real Stripe Checkout redirect, or a real email provider).
