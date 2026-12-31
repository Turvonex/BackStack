/** Playground work kept in the browser: no account, nothing sent to the API. */

import { parseDbName, type DbName } from "./dbName";

export type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type PlaygroundTab = "sql" | "node";
export type NodeFiles = { "server.js": string };
export type Handoff = { tab: PlaygroundTab; code: string; db?: DbName };

export const SQL_KEY = "bs_playground_sql";
export const NODE_KEY = "bs_playground_node";
export const DB_KEY = "bs_playground_db";
/** sessionStorage: code a lesson's "Open in playground" button hands over. */
export const HANDOFF_KEY = "bs_playground_handoff";

const MAX_CODE = 100_000;

export const STARTER_SQL = `-- The sample has three tables: users, posts and orders.
-- Run with Ctrl+Enter (Cmd+Enter on a Mac). Reset rebuilds the database you picked.
select u.name, count(o.id) as orders, round(sum(o.total_cents) / 100.0, 2) as spent
from users u
left join orders o on o.user_id = u.id and o.status = 'paid'
group by u.id
order by spent desc nulls last;
`;

export const STARTER_SERVER = `const express = require("express");

const app = express();
app.use(express.json());

const notes = [{ id: 1, text: "first note" }];

app.get("/", (req, res) => {
  res.json({ message: "hello" });
});

app.get("/notes", (req, res) => {
  res.json(notes);
});

app.post("/notes", (req, res) => {
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  if (!text) return res.status(400).json({ error: "text is required" });
  const note = { id: notes.length + 1, text };
  notes.push(note);
  res.status(201).json(note);
});

app.listen(3000, () => console.log("Listening on http://localhost:3000"));
`;

function get(store: Store, key: string): string | null {
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

function set(store: Store, key: string, value: string): void {
  try {
    store.setItem(key, value);
  } catch {
    // Private mode or a full store: the work just isn't kept.
  }
}

function parse(raw: string | null): unknown {
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function readSql(store: Store): string {
  return get(store, SQL_KEY) ?? STARTER_SQL;
}

export function saveSql(store: Store, text: string): void {
  set(store, SQL_KEY, text);
}

export function readDb(store: Store): DbName {
  return parseDbName(get(store, DB_KEY)) ?? "sample";
}

export function saveDb(store: Store, name: DbName): void {
  set(store, DB_KEY, name);
}

/** The query is saved with the database it was written for. */
export function saveQuery(store: Store, text: string, db: DbName): void {
  saveSql(store, text);
  saveDb(store, db);
}

/** What the SQL tab opens with. With no saved query it is the starter, which only runs on the sample. */
export function readSaved(store: Store): { code: string; db: DbName } {
  const code = get(store, SQL_KEY);
  return code === null ? { code: STARTER_SQL, db: "sample" } : { code, db: readDb(store) };
}

export function readNodeFiles(store: Store): NodeFiles {
  const value = parse(get(store, NODE_KEY)) as { "server.js"?: unknown } | null;
  return typeof value?.["server.js"] === "string" ? { "server.js": value["server.js"] } : { "server.js": STARTER_SERVER };
}

export function saveNodeFiles(store: Store, files: NodeFiles): void {
  set(store, NODE_KEY, JSON.stringify(files));
}

export function writeHandoff(store: Store, handoff: Handoff): void {
  set(store, HANDOFF_KEY, JSON.stringify(handoff));
}

/** The lesson's code, once: it is removed as it is read. */
export function takeHandoff(store: Store): Handoff | null {
  const value = parse(get(store, HANDOFF_KEY)) as { tab?: unknown; code?: unknown; db?: unknown } | null;
  try {
    store.removeItem(HANDOFF_KEY);
  } catch {
    // nothing to remove
  }
  if (value?.tab !== "sql" && value?.tab !== "node") return null;
  if (typeof value.code !== "string" || value.code.length > MAX_CODE) return null;
  const db = parseDbName(value.db);
  return { tab: value.tab, code: value.code, ...(db ? { db } : {}) };
}

const BACKUP = { sql: `${SQL_KEY}_backup`, node: `${NODE_KEY}_backup` } as const;
const BACKUP_DB = `${DB_KEY}_backup`;

/** Before lesson code replaces the editor, keep the learner's saved work so it can come back. */
export function backupSaved(store: Store, which: "sql" | "node"): void {
  const saved = get(store, which === "sql" ? SQL_KEY : NODE_KEY);
  if (saved === null) return;
  set(store, BACKUP[which], saved);
  if (which === "sql") set(store, BACKUP_DB, readDb(store));
}

/** The backed-up query with the database it was written for, or null. */
export function readSqlBackup(store: Store): { code: string; db: DbName } | null {
  const code = get(store, BACKUP.sql);
  return code === null ? null : { code, db: parseDbName(get(store, BACKUP_DB)) ?? "sample" };
}

/** The backed-up query or server.js, or null. */
export function readBackup(store: Store, which: "sql" | "node"): string | null {
  const raw = get(store, BACKUP[which]);
  if (raw === null || which === "sql") return raw;
  const value = parse(raw) as { "server.js"?: unknown } | null;
  return typeof value?.["server.js"] === "string" ? value["server.js"] : null;
}

export function clearBackup(store: Store, which: "sql" | "node"): void {
  try {
    store.removeItem(BACKUP[which]);
    if (which === "sql") store.removeItem(BACKUP_DB);
  } catch {
    // nothing to clear
  }
}
