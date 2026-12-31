/* Loose mdast shape: enough for this walk without another dependency. */
type Node = { type: string; meta?: string | null; children?: Node[]; data?: { hProperties?: Record<string, string> } };

/**
 * ```sql playground marks a block that runs as it is in the playground; CodeBlock shows
 * "Open in playground" only on those. Most lesson code needs its own tables, Postgres or
 * packages the playground doesn't have, so the button is opt-in.
 */
export function remarkPlayground() {
  const walk = (node: Node): void => {
    if (node.type === "code" && /(^|\s)playground(\s|$)/.test(node.meta ?? "")) {
      node.data = { ...node.data, hProperties: { ...node.data?.hProperties, "data-playground": "" } };
    }
    node.children?.forEach(walk);
  };
  return (tree: Node) => walk(tree);
}
