import type { Track } from "@backstack/shared";
import remarkGfm from "remark-gfm";
import { remarkPlayground } from "./remarkPlayground";

/** MDX options shared by the lesson page and the content tests (GFM adds tables and task lists; remarkPlayground marks ```sql playground fences). */
export const mdxOptions = { mdxOptions: { remarkPlugins: [remarkGfm, remarkPlayground] } };

/** Node track lessons also get their JavaScript twins (remarkJsFlavor). Server only: it uses node:module. */
export async function trackMdxOptions(track: Track) {
  if (track !== "node") return mdxOptions;
  const { remarkJsFlavor } = await import("./remarkJsFlavor");
  return { mdxOptions: { remarkPlugins: [remarkGfm, remarkPlayground, remarkJsFlavor] } };
}
