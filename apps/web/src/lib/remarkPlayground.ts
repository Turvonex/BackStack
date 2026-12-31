import { parseDbName } from "./playground/dbName";

/* Loose mdast shape: enough for this walk without another dependency. */
type Node = { type: string; meta?: string | null; children?: Node[]; data?: { hProperties?: Record<string, string> } };

/**
 * ```sql playground marks a block that runs as it is in the playground; CodeBlock shows
 * "Open in playground" only on those. `db=notes@14` names the database it runs against
 * (sample when absent or unknown). Most lesson code needs its own files or packages
 * the playground doesn't have, so the button is opt-in.
 */
export function remarkPlayground() {
  const walk = (node: Node): void => {
    if (node.type === "code" && /(^|\s)playground(\s|$)/.test(node.meta ?? "")) {
      const db = parseDbName(/(?:^|\s)db=(\S+)/.exec(node.meta ?? "")?.[1]) ?? "sample";
      node.data = { ...node.data, hProperties: { ...node.data?.hProperties, "data-playground": db } };
    }
    node.children?.forEach(walk);
  };
  return (tree: Node) => walk(tree);
}
