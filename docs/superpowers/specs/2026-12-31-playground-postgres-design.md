# Playground: Postgres and lesson databases

Approved by the owner on 2026-12-31 ("Ok" to approach A and the design below).

## Why

"Open in playground" works on only 5 of the course's 57 SQL blocks. The track's SQL is Postgres, it runs against the course's notes app, and that app's tables change from lesson to lesson. The playground runs SQLite against one fixed sample, so most lesson SQL fails there.

## Goals

- The playground's SQL tab runs real Postgres in the browser.
- The learner picks a database: Sample shop, Bookshop (lesson 07), Notes app as of lesson N, or Empty.
- "Open in playground" on a lesson block opens the playground with the database that block needs.
- Most lesson SQL blocks get the button. A test proves every marked block runs.

## Non-goals

- The lesson "Try it" boxes stay on SQLite (sql.js). They are small and need no change.
- No server: everything runs in the browser.
- Database changes are not kept between visits. The query text still is.
- No Postgres features that PGlite cannot do (`CREATE DATABASE`, roles and logins, extensions it lacks). Blocks that need them stay unmarked.

## Approaches considered

- **A. Postgres only in the playground's SQL tab (picked).** One engine, the same one the course teaches. The first SQL-tab visit downloads about 3 MB instead of 0.6 MB.
- B. A SQLite/Postgres switch. Lighter by default, but two engines to explain, and lesson code runs on only one of them.
- C. Rewrite Postgres syntax for SQLite. Fragile, and it teaches the wrong dialect. Ruled out.

## Design

- **Engine.** `@electric-sql/pglite` (checked: version 0.6.4 runs all 21 course migrations in Node). It is lazy-loaded when the SQL tab opens, with its files served from our own origin, so the playground's cross-origin isolation and the CSP keep working.
- **Databases.** Each is a seed script that builds it from nothing:
  - `sample`: today's sample shop (users, posts, orders, books), moved to Postgres.
  - `bookshop`: lesson 07's books table plus its `orders(id, book_id, customer)`, so the JOIN block runs.
  - `notes@N`: the course migrations introduced up to lesson N, plus a few demo users, orgs and notes. The migrations are copied into the web app, each tagged with the lesson that introduces it.
  - `empty`: nothing, for `CREATE TABLE` practice.
- **Picker.** A select in the SQL tab. Changing it or pressing Reset rebuilds the chosen database. The choice is saved with the query.
- **Lesson fences.** `sql playground db=<name>` (for example `db=notes@14`). A bare `sql playground` means `sample`. The handoff to the playground carries the database name.
- **Marking script.** A script runs every lesson SQL block against the candidate databases: notes as of that block's own lesson first, then the others. It reports which database each block runs on, and adds the fence marker to blocks that run. Blocks that run nowhere are listed and left unmarked.
- **Test.** The existing lesson-block test changes to run each marked block against its declared database in PGlite under Node, and to fail on any error.

## Left to the builder

- Exactly how PGlite's files are served and loaded in Next.js (a browser spike comes first).
- Which demo rows the notes database gets, and which lesson introduces each of the early migrations (001–006).
- Result display for Postgres types (timestamps, booleans, json) in the existing results table.
