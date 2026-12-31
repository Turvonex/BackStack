import { describe, expect, it } from "vitest";
import {
  HANDOFF_KEY,
  NODE_KEY,
  readNodeFiles,
  readSql,
  saveNodeFiles,
  saveSql,
  SQL_KEY,
  STARTER_SERVER,
  STARTER_SQL,
  takeHandoff,
  writeHandoff,
  saveQuery,
  backupSaved,
  readBackup,
  clearBackup,
  DB_KEY,
  readDb,
  saveDb,
  readSaved,
  readSqlBackup,
} from "./storage";

function memory() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

describe("saved work", () => {
  it("uses the keys the plan names", () => {
    expect([SQL_KEY, NODE_KEY, HANDOFF_KEY]).toEqual(["bs_playground_sql", "bs_playground_node", "bs_playground_handoff"]);
  });

  it("starts from the starters", () => {
    const store = memory();
    expect(readSql(store)).toBe(STARTER_SQL);
    expect(readNodeFiles(store)).toEqual({ "server.js": STARTER_SERVER });
  });

  it("gives back what was saved", () => {
    const store = memory();
    saveSql(store, "select 1");
    saveNodeFiles(store, { "server.js": "// mine" });
    expect(readSql(store)).toBe("select 1");
    expect(readNodeFiles(store)).toEqual({ "server.js": "// mine" });
  });

  it("falls back to the starter when the saved value is broken", () => {
    const store = memory();
    store.setItem(NODE_KEY, "{not json");
    expect(readNodeFiles(store)).toEqual({ "server.js": STARTER_SERVER });
    store.setItem(NODE_KEY, JSON.stringify({ "server.js": 42 }));
    expect(readNodeFiles(store)).toEqual({ "server.js": STARTER_SERVER });
  });

  it("survives a storage that throws (private mode)", () => {
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); }, removeItem: () => {} };
    expect(readSql(broken)).toBe(STARTER_SQL);
    expect(() => saveSql(broken, "x")).not.toThrow();
  });
});

describe("lesson handoff", () => {
  it("is read once", () => {
    const store = memory();
    writeHandoff(store, { tab: "sql", code: "select * from users" });
    expect(takeHandoff(store)).toEqual({ tab: "sql", code: "select * from users" });
    expect(takeHandoff(store)).toBeNull();
  });

  it("carries the database", () => {
    const store = memory();
    writeHandoff(store, { tab: "sql", code: "select 1", db: "notes@14" });
    expect(takeHandoff(store)).toEqual({ tab: "sql", code: "select 1", db: "notes@14" });
  });

  it("drops a database it doesn't know and keeps the code", () => {
    const store = memory();
    store.setItem(HANDOFF_KEY, JSON.stringify({ tab: "sql", code: "select 1", db: "notes@999" }));
    const handoff = takeHandoff(store);
    expect(handoff).toEqual({ tab: "sql", code: "select 1" });
    expect(handoff && "db" in handoff).toBe(false);
  });

  it("refuses an unknown tab or very long code", () => {
    const store = memory();
    store.setItem(HANDOFF_KEY, JSON.stringify({ tab: "python", code: "x" }));
    expect(takeHandoff(store)).toBeNull();
    store.setItem(HANDOFF_KEY, JSON.stringify({ tab: "node", code: "x".repeat(100_001) }));
    expect(takeHandoff(store)).toBeNull();
    expect(store.map.has(HANDOFF_KEY)).toBe(false);
  });
});

describe("backup before lesson code replaces saved work", () => {
  it("keeps the saved query and server file until cleared", () => {
    const store = memory();
    saveSql(store, "select 42");
    saveNodeFiles(store, { "server.js": "// mine" });
    backupSaved(store, "sql");
    backupSaved(store, "node");
    saveSql(store, "lesson code");
    expect(readBackup(store, "sql")).toBe("select 42");
    expect(readBackup(store, "node")).toBe("// mine");
    clearBackup(store, "sql");
    expect(readBackup(store, "sql")).toBeNull();
  });

  it("has nothing to back up when nothing was saved", () => {
    const store = memory();
    backupSaved(store, "sql");
    expect(readBackup(store, "sql")).toBeNull();
  });
});

describe("chosen database", () => {
  it("is kept under its own key", () => {
    const store = memory();
    saveDb(store, "notes@14");
    expect(DB_KEY).toBe("bs_playground_db");
    expect(store.map.get(DB_KEY)).toBe("notes@14");
    expect(readDb(store)).toBe("notes@14");
  });

  it("is sample when missing, unknown or unreadable", () => {
    const store = memory();
    expect(readDb(store)).toBe("sample");
    for (const bad of ["drop", "notes@abc"]) {
      store.setItem(DB_KEY, bad);
      expect(readDb(store)).toBe("sample");
    }
    expect(readDb({ ...store, getItem: () => { throw new Error("denied"); } })).toBe("sample");
  });
});

describe("saveQuery", () => {
  it("keeps the database with the query", () => {
    const data = new Map<string, string>();
    const store = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
    saveQuery(store, "select 1", "notes@14");
    expect(readSql(store)).toBe("select 1");
    expect(readDb(store)).toBe("notes@14");
  });
});

describe("the saved query and database are a pair", () => {
  it("gives back both", () => {
    const store = memory();
    saveQuery(store, "select 1", "notes@14");
    expect(readSaved(store)).toEqual({ code: "select 1", db: "notes@14" });
  });

  it("opens the starter on sample when no query is saved, whatever database was chosen", () => {
    const store = memory();
    expect(readSaved(store)).toEqual({ code: STARTER_SQL, db: "sample" });
    saveDb(store, "bookshop");
    expect(readSaved(store)).toEqual({ code: STARTER_SQL, db: "sample" });
  });

  it("backs the pair up together, so a later database choice doesn't change it", () => {
    const store = memory();
    saveQuery(store, "select 42", "notes@14");
    backupSaved(store, "sql");
    saveQuery(store, "lesson code", "bookshop");
    expect(readSqlBackup(store)).toEqual({ code: "select 42", db: "notes@14" });
    clearBackup(store, "sql");
    expect(readSqlBackup(store)).toBeNull();
    expect([...store.map.keys()].filter((k) => k.includes("backup"))).toEqual([]);
  });

  it("restores on sample when the backup has no database", () => {
    const store = memory();
    store.setItem(`${SQL_KEY}_backup`, "select 7");
    store.setItem(DB_KEY, "bookshop");
    expect(readSqlBackup(store)).toEqual({ code: "select 7", db: "sample" });
  });
});
