import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// The Node tab pulls in xterm and WebContainers; it has its own tests.
vi.mock("./NodeTab", () => ({ NodeTab: () => null }));

import { pickInitial, Playground } from "./Playground";
import { ResultTables } from "./ResultTables";
import { SqlTab } from "./SqlTab";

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
    expect(pickInitial(null, "local")).toEqual({ tab: "local", sqlCode: null, nodeCode: null });
  });
  it("a sql handoff selects SQL and carries its code", () => {
    expect(pickInitial({ tab: "sql", code: "select 1" }, "node")).toEqual({ tab: "sql", sqlCode: "select 1", nodeCode: null });
  });
  it("a node handoff selects Node and carries its code", () => {
    expect(pickInitial({ tab: "node", code: "x()" }, "sql")).toEqual({ tab: "node", sqlCode: null, nodeCode: "x()" });
  });
});

describe("SqlTab", () => {
  it("puts handed-over code in the SQL textarea", () => {
    const html = renderToStaticMarkup(<SqlTab lang="en" initialCode="select 42" />);
    expect(html).toMatch(/<textarea[^>]*>select 42<\/textarea>/);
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
});
