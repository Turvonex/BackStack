import { describe, expect, it } from "vitest";
import { remarkPlayground } from "./remarkPlayground";

type Node = { type: string; meta?: string | null; children?: Node[]; data?: { hProperties?: Record<string, string> } };

describe("remarkPlayground", () => {
  it("marks only fences whose meta says playground", () => {
    const marked: Node = { type: "code", meta: "playground" };
    const other: Node = { type: "code", meta: "title=x" };
    const bare: Node = { type: "code" };
    const tree: Node = { type: "root", children: [{ type: "blockquote", children: [marked] }, other, bare] };
    remarkPlayground()(tree);
    expect(marked.data?.hProperties?.["data-playground"]).toBe("sample");
    expect(other.data?.hProperties?.["data-playground"]).toBeUndefined();
    expect(bare.data).toBeUndefined();
  });

  it("carries the fence's database, sample when it names none it knows", () => {
    const db = (meta: string) => {
      const node: Node = { type: "code", meta };
      remarkPlayground()(node);
      return node.data?.hProperties?.["data-playground"];
    };
    expect(db("playground db=notes@14")).toBe("notes@14");
    expect(db("playground db=bookshop")).toBe("bookshop");
    expect(db("playground")).toBe("sample");
    expect(db("playground db=notes@999")).toBe("sample");
    expect(db("playground db=drop")).toBe("sample");
  });
});
