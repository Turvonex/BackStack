# Playground — design

Approved by the owner on 2026-12-29. The licence question was settled on 2026-12-31: BackStack stays free and has no income, so both tabs are built.

## Why

Learners get practice outside the fixed lesson exercises, with nothing to install and no cost on our server.

## Goals

- A `/playground` page, open to everyone. It needs no account and keeps nothing on the server.
- **SQL tab:** a sample database of users, posts and orders. The learner can run any statement, results show as tables, and Reset restores the sample.
- **Node tab:** a starter Express app running in the browser (StackBlitz WebContainers), with:
  - a code editor;
  - a terminal showing the server's output;
  - a request box: pick a method, path and body, then see the status and body that come back.
- **Go and Rust tab:** the commands to run the code on your own computer. There is no sandbox for these languages.
- Lesson code blocks in SQL or JavaScript get an "Open in playground" button.
- Work (the SQL text and the Node files) is saved in the browser's localStorage.
- Each tab's engine is loaded only when that tab is opened.
- Links in the menu bar (under Lab) and in the sidebar.

## Non-goals

- No TypeScript in the Node tab. TypeScript blocks get no button.
- No accounts or sharing links.
- No full code editor library: a monospace textarea, like the spike.
- No saving of database changes across visits. The SQL text is kept, and the database starts from the sample on each visit or Reset.

## Anti-goals

- The rest of the site must not change. The isolation headers go on `/playground` only.
- Chrome and Edge get the full page. Safari and Firefox still get the SQL and Go/Rust tabs, plus a clear note on the Node tab. The page must never fail with a blank screen.

## Constraints

- WebContainers need a cross-origin isolated page. `/playground` alone is sent `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. require-corp is chosen because Safari doesn't support credentialless.
- Headers only arrive with a full page load. Every link to `/playground` is a plain document link (no client-side navigation), and the page checks `crossOriginIsolated` before booting.
- The report-only CSP gains the WebContainer origins (`*.webcontainer-api.io` for frames and connections; `*.stackblitz.com` / `*.staticblitz.com` for connections). Otherwise the live CSP reports would fill up.
- Licence: per StackBlitz, a licence is "required for production usage of the API in a commercial, for-profit setting". BackStack is free with no income, so no API key is used. Revisit this if that changes.

## Approaches

1. **WebContainers in the page (picked).** Real Node and npm in the browser, at no server cost. It is limited to Chromium-class browsers, and the spike proved it works.
2. **A server-side sandbox on Render.** It works in every browser, but costs money, needs abuse controls and uses up the free API's hours. Rejected.
3. **No Node tab, just copyable commands.** Free and works everywhere, but there's no live practice. Kept only for Go and Rust.

## Decisions taken (builder's calls)

- **The request box runs inside the container.** It spawns `node` with a small fetch script against `localhost:3000` and prints JSON. This avoids CORS against the cross-origin preview URL.
- **Handoff from a lesson.** The button writes `{tab, code}` to sessionStorage under `bs_playground_handoff` and loads `/playground?tab=sql|node`. Code never goes in the URL. In the Node tab, the handed-off code replaces `server.js`. The previous file stays recoverable with "Starter".
- **Storage keys.** `bs_playground_sql` holds the query text. `bs_playground_node` holds `{ "server.js": string }`.
- **SQL tab statements.** It runs several statements in one go and shows each result set. Rows are capped at 1000 per result, as in try-it.
- **Strings** live in the existing `en` i18n catalog.
