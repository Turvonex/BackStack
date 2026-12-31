import { isValidElement, type ComponentProps, type ReactNode } from "react";
import { textOf } from "@/lib/lessonHeadings";
import { parseDbName } from "@/lib/playground/dbName";
import { CopyCodeButton } from "./CopyCodeButton";
import { OpenInPlayground } from "./OpenInPlayground";

const LABELS: Record<string, string> = {
  bash: "Terminal",
  sh: "Terminal",
  shell: "Terminal",
  console: "Terminal",
  powershell: "Terminal",
  ps1: "Terminal",
  ts: "TypeScript",
  typescript: "TypeScript",
  js: "JavaScript",
  javascript: "JavaScript",
  py: "Python",
  python: "Python",
  go: "Go",
  golang: "Go",
  rust: "Rust",
  rs: "Rust",
  json: "JSON",
  sql: "SQL",
  yaml: "YAML",
  yml: "YAML",
  dockerfile: "Dockerfile",
  docker: "Dockerfile",
  nginx: "nginx",
  http: "HTTP",
  html: "HTML",
  ini: "Config",
  env: "Config",
};

const fenceLang = (className: string | undefined) =>
  className?.split(/\s+/).find((c) => c.startsWith("language-"))?.slice("language-".length);

/** The playground tab that can run a fence's code: SQL or JavaScript only, else null. */
export function playgroundTab(className: string | undefined): "sql" | "node" | null {
  const lang = fenceLang(className)?.toLowerCase();
  if (lang === "sql") return "sql";
  return lang === "js" || lang === "javascript" ? "node" : null;
}

/** The label for a fence's `language-x` class, or null when the fence names no language. */
export function codeLabel(className: string | undefined): string | null {
  const lang = fenceLang(className);
  if (!lang) return null;
  return LABELS[lang.toLowerCase()] ?? lang;
}

/**
 * A lesson code block: language label and copy button above the code, plus "Open in playground" on
 * SQL and JavaScript blocks marked for it. `switcher` (Node lessons' TypeScript | JavaScript buttons) takes the label's place.
 */
export function CodeBlock({ switcher, ...props }: ComponentProps<"pre"> & { switcher?: ReactNode }) {
  const child = props.children;
  const childProps = isValidElement<Record<string, unknown>>(child) ? child.props : undefined;
  const className = typeof childProps?.className === "string" ? childProps.className : undefined;
  const label = codeLabel(className);
  // Only blocks the lesson marks (```sql playground, see remarkPlayground) run as they are.
  const marker = childProps?.["data-playground"];
  const tab = marker !== undefined ? playgroundTab(className) : null;
  const db = tab === "sql" ? (parseDbName(marker) ?? "sample") : undefined;
  const code = textOf(child).replace(/\n$/, "");
  return (
    <figure className="code-block">
      <figcaption className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-3 py-1.5 text-xs text-subtle">
        {switcher ?? <span>{label ?? ""}</span>}
        <span className="ml-auto flex items-center gap-1">
          {tab ? <OpenInPlayground tab={tab} code={code} db={db} /> : null}
          <CopyCodeButton text={code} />
        </span>
      </figcaption>
      <pre {...props} />
    </figure>
  );
}
