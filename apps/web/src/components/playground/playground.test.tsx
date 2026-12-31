import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// The Node tab pulls in xterm and WebContainers; it has its own tests.
vi.mock("./NodeTab", () => ({ NodeTab: () => null }));

import { pickInitial, Playground } from "./Playground";
import { ResultTables } from "./ResultTables";
import { SqlTab } from "./SqlTab";
import { NOTES_LESSONS } from "@/lib/playground/databases";
import { takeHandoff } from "@/lib/playground/storage";

describe("Playground", () => {
  it("renders three tab buttons with the role tab", () => {
    const html = renderToStaticMarkup(<Playground lang="en" initialTab="sql" />);
    expect(html.match(/role="tab"/g)).toHaveLength(3);
    expect(html).toContain('role="tablist"');
  });
  it("selects the Go and Rust panel for initialTab local", () => {
    const html = renderToStaticMarkup(<Playground lang="en" initialTab="local" />);
    expect(html).toMatch(/aria-selected="true"[^>]*>Go and Rust</);
    expect(html).toContain("go mod init notes");
    expect(html).toContain("cargo new notes");
    expect(html).toContain('href="/learn/track/01-your-tools"');
  });
});

describe("pickInitial", () => {
  it("keeps the requested tab without a handoff", () => {
    expect(pickInitial(null, "local")).toEqual({ tab: "local", sqlCode: null, sqlDb: null, nodeCode: null });
  });
  it("a sql handoff selects SQL and carries its code", () => {
    expect(pickInitial({ tab: "sql", code: "select 1" }, "node")).toEqual({ tab: "sql", sqlCode: "select 1", sqlDb: "sample", nodeCode: null });
  });
  it("a sql handoff whose database was dropped opens the sample, not the saved choice", () => {
    const store = new Map<string, string>([["bs_playground_handoff", JSON.stringify({ tab: "sql", code: "select 1", db: "notes@999" })]]);
    const handoff = takeHandoff({ getItem: (k) => store.get(k) ?? null, setItem: () => {}, removeItem: () => {} });
    expect(pickInitial(handoff, "sql").sqlDb).toBe("sample");
  });
  it("a sql handoff with a database carries it", () => {
    expect(pickInitial({ tab: "sql", code: "select 1", db: "notes@14" }, "sql").sqlDb).toBe("notes@14");
  });
  it("a node handoff selects Node and carries its code", () => {
    expect(pickInitial({ tab: "node", code: "x()" }, "sql")).toEqual({ tab: "node", sqlCode: null, sqlDb: null, nodeCode: "x()" });
  });
});

describe("SqlTab", () => {
  it("puts handed-over code in the SQL textarea", () => {
    const html = renderToStaticMarkup(<SqlTab lang="en" initialCode="select 42" initialDb={null} />);
    expect(html).toMatch(/<textarea[^>]*>select 42<\/textarea>/);
  });
  const labels = (html: string) => [...html.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]);
  it("lists the databases in the picker", () => {
    const html = renderToStaticMarkup(<SqlTab lang="en" initialCode={null} initialDb={null} />);
    expect(html).toContain(">Database<");
    expect(labels(html)).toEqual(["Sample shop", "Bookshop (lesson 07)", "Empty", ...NOTES_LESSONS.map((n) => `Notes app, lesson ${n}`)]);
  });
  it("selects the handed-over database, listing a lesson between the changes in order", () => {
    const html = renderToStaticMarkup(<SqlTab lang="en" initialCode="select 1" initialDb="notes@14" />);
    expect(html).toMatch(/<option value="notes@14" selected="">Notes app, lesson 14</);
    expect(labels(html).slice(3, 6)).toEqual(["Notes app, lesson 9", "Notes app, lesson 14", "Notes app, lesson 15"]);
  });
  it("cannot run until Postgres has started", () => {
    const html = renderToStaticMarkup(<SqlTab lang="en" initialCode={null} initialDb={null} />);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*><span[^>]*>Starting Postgres…<\/span><\/button>/);
  });
});

describe("ResultTables", () => {
  it("shows headers, cells and NULL", () => {
    const html = renderToStaticMarkup(<ResultTables lang="en" results={[{ columns: ["name", "email"], values: [["Rafi", null]] }]} />);
    expect(html).toContain(">name</th>");
    expect(html).toContain(">Rafi</td>");
    expect(html).toContain(">NULL</td>");
  });
  it("says when a result has no rows", () => {
    const html = renderToStaticMarkup(<ResultTables lang="en" results={[{ columns: ["id"], values: [] }]} />);
    expect(html).toContain("No rows.");
  });
  it("says once that a truncated result was cut", () => {
    const table = { columns: ["n"], values: [[1]] };
    const html = renderToStaticMarkup(<ResultTables lang="en" results={[table, table]} truncated />);
    expect(html.match(/Showing the first 1000 rows\./g)).toHaveLength(1);
    expect(renderToStaticMarkup(<ResultTables lang="en" results={[table]} />)).not.toContain("1000");
  });
});
