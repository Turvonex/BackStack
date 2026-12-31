import { isValidElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
}));

import { CodeBlock, codeLabel, playgroundTab } from "./CodeBlock";
import { OpenInPlayground } from "./OpenInPlayground";
import { headingComponents } from "./Headings";
import { OnThisPage } from "./OnThisPage";
import { LessonFinish } from "./LessonFinish";
import { LessonPre } from "@/components/tryit/LessonPre";
import { trackComponents } from "@/components/track/trackMdx";

const fence = (lang: string | null, text: string) => (
  <code className={lang ? `language-${lang}` : undefined}>{text}</code>
);

describe("codeLabel", () => {
  it("names the language a learner would recognise", () => {
    expect(codeLabel("language-bash")).toBe("Terminal");
    expect(codeLabel("language-powershell")).toBe("Terminal");
    expect(codeLabel("language-ts")).toBe("TypeScript");
    expect(codeLabel("language-python")).toBe("Python");
    expect(codeLabel("language-dockerfile")).toBe("Dockerfile");
    expect(codeLabel("language-toml")).toBe("toml");
    expect(codeLabel("language-go")).toBe("Go");
    expect(codeLabel("language-golang")).toBe("Go");
    expect(codeLabel("language-rust")).toBe("Rust");
    expect(codeLabel("language-rs")).toBe("Rust");
    expect(codeLabel(undefined)).toBeNull();
  });
});

describe("CodeBlock", () => {
  it("shows the language and a copy button above the code", () => {
    const html = renderToStaticMarkup(<CodeBlock>{fence("bash", "npm start")}</CodeBlock>);
    expect(html).toContain("Terminal");
    expect(html).toContain("Copy");
    expect(html).toContain("<pre");
    expect(html).toContain("npm start");
  });
  it("still offers copy without a language", () => {
    const html = renderToStaticMarkup(<CodeBlock>{fence(null, "x")}</CodeBlock>);
    expect(html).toContain("Copy");
  });
});

describe("playgroundTab", () => {
  it("sends SQL to the SQL tab and JavaScript to the Node tab, and nothing else", () => {
    expect(playgroundTab("language-sql")).toBe("sql");
    expect(playgroundTab("language-js")).toBe("node");
    expect(playgroundTab("language-javascript")).toBe("node");
    for (const other of ["language-ts", "language-go", "language-rust", "language-bash", "language-json", undefined]) {
      expect(playgroundTab(other)).toBeNull();
    }
  });
});

describe("Open in playground", () => {
  const block = (lang: string, marked = true) =>
    renderToStaticMarkup(
      <CodeBlock>
        <code className={`language-${lang}`} {...(marked ? { "data-playground": "" } : {})}>x</code>
      </CodeBlock>,
    );

  it("is offered on SQL and JavaScript blocks marked for the playground", () => {
    expect(block("sql")).toContain("Open in playground");
    expect(block("js")).toContain("Open in playground");
  });

  it("is not offered on unmarked blocks: most lesson code needs its own tables or packages", () => {
    expect(block("sql", false)).not.toContain("Open in playground");
    expect(block("js", false)).not.toContain("Open in playground");
  });

  it("is not offered on other languages", () => {
    for (const lang of ["ts", "go", "bash"]) expect(block(lang)).not.toContain("Open in playground");
  });

  it("follows the Node switcher: only the JavaScript pane has it", () => {
    const { pre: Pre } = trackComponents("node");
    const pane = (lang: string) =>
      renderToStaticMarkup(
        <Pre>
          <code className={`language-${lang}`} data-flavored="" data-playground="">x</code>
        </Pre>,
      );
    expect(pane("js")).toContain("aria-pressed");
    expect(pane("js")).toContain("Open in playground");
    expect(pane("ts")).not.toContain("Open in playground");
  });

  it("hands a SQL block's database to the button, and none for JavaScript", () => {
    const props = (lang: string) => {
      const found: Record<string, unknown>[] = [];
      const walk = (node: unknown): void => {
        if (Array.isArray(node)) return node.forEach(walk);
        if (!isValidElement<Record<string, unknown>>(node)) return;
        if (node.type === OpenInPlayground) found.push(node.props);
        walk(node.props.children);
      };
      walk(CodeBlock({ children: <code className={`language-${lang}`} {...{ "data-playground": "notes@14" }}>x</code> }));
      return found[0];
    };
    expect(props("sql")).toEqual({ tab: "sql", code: "x", db: "notes@14" });
    expect(props("js")?.db).toBeUndefined();
  });

  it("puts the database in the handoff", () => {
    const saved = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { setItem: (k: string, v: string) => saved.set(k, v) });
    vi.stubGlobal("location", { assign: vi.fn() });
    OpenInPlayground({ tab: "sql", code: "select 1;", db: "bookshop" }).props.onClick();
    expect(JSON.parse(saved.get("bs_playground_handoff")!)).toEqual({ tab: "sql", code: "select 1;", db: "bookshop" });
    vi.unstubAllGlobals();
  });

  it("hands the code over, then loads the playground on the right tab", () => {
    const saved = new Map<string, string>();
    const assign = vi.fn();
    vi.stubGlobal("sessionStorage", { setItem: (k: string, v: string) => saved.set(k, v) });
    vi.stubGlobal("location", { assign });
    OpenInPlayground({ tab: "sql", code: "select 1;" }).props.onClick();
    expect(JSON.parse(saved.get("bs_playground_handoff")!)).toEqual({ tab: "sql", code: "select 1;" });
    expect(assign).toHaveBeenCalledWith("/playground?tab=sql");
    vi.unstubAllGlobals();
  });
});

describe("lesson pre", () => {
  it("Foundations lessons get the new code block", () => {
    expect(renderToStaticMarkup(<LessonPre>{fence("js", "1")}</LessonPre>)).toContain("Copy");
  });
  it("track lessons get it too", () => {
    const { pre: Pre } = trackComponents("node");
    expect(renderToStaticMarkup(<Pre>{fence("ts", "1")}</Pre>)).toContain("TypeScript");
  });
});

describe("headingComponents", () => {
  it("gives h2 and h3 ids that match the steps list, repeats included", () => {
    const { h2: H2, h3: H3 } = headingComponents();
    const html = renderToStaticMarkup(
      <>
        <H2>Steps</H2>
        <H3>1. Install <code>redis</code></H3>
        <H2>Steps</H2>
      </>,
    );
    expect(html).toContain('<h2 id="steps"');
    expect(html).toContain('<h3 id="1-install-redis"');
    expect(html).toContain('<h2 id="steps-2"');
  });
});

describe("OnThisPage", () => {
  it("links each heading and indents step headings", () => {
    const html = renderToStaticMarkup(
      <OnThisPage
        lang="en"
        headings={[
          { depth: 2, text: "Steps", id: "steps" },
          { depth: 3, text: "1. Install", id: "1-install" },
        ]}
      />,
    );
    expect(html).toContain('href="#steps"');
    expect(html).toContain('href="#1-install"');
    expect(html).toContain("On this page");
  });
  it("renders nothing for a lesson with fewer than two headings", () => {
    expect(renderToStaticMarkup(<OnThisPage lang="en" headings={[{ depth: 2, text: "A", id: "a" }]} />)).toBe("");
  });
});

describe("LessonFinish", () => {
  it("puts the complete control and the next lesson in one card", () => {
    const html = renderToStaticMarkup(
      <LessonFinish lang="en" complete={<button>Mark as complete</button>} next={{ href: "/learn/http", title: "HTTP" }} />,
    );
    expect(html).toContain("Mark as complete");
    expect(html).toContain('href="/learn/http"');
    expect(html).toContain("Next lesson");
    expect(html).toContain("HTTP");
  });
  it("previews the next lesson on hover when its summary is known", () => {
    const html = renderToStaticMarkup(
      <LessonFinish lang="en" complete={null} next={{ href: "/learn/http", title: "HTTP", summary: "Requests and responses", minutes: 8 }} />,
    );
    // The link is the hover card's trigger; the card itself only renders on hover.
    expect(html).toMatch(/<a[^>]*data-state="closed"[^>]*href="\/learn\/http"|<a[^>]*href="\/learn\/http"[^>]*data-state="closed"/);
    expect(html).not.toContain("Requests and responses");
  });
  it("shows only the complete control on the last lesson", () => {
    const html = renderToStaticMarkup(<LessonFinish lang="en" complete={<button>Done</button>} next={null} />);
    expect(html).not.toContain("Next lesson");
  });
});
