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
    expect(marked.data?.hProperties?.["data-playground"]).toBe("");
    expect(other.data?.hProperties?.["data-playground"]).toBeUndefined();
    expect(bare.data).toBeUndefined();
  });
});
