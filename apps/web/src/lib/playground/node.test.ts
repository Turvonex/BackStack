import { describe, expect, it } from "vitest";
import { fileTree, formatBody, lockTerminalFocus, nodeSupport, onPortEvent, PACKAGE_JSON, SERVER_PORT, stripAnsi } from "./node";

describe("nodeSupport", () => {
  it("is ok on an isolated page with SharedArrayBuffer", () => {
    expect(nodeSupport({ crossOriginIsolated: true, SharedArrayBuffer })).toBe("ok");
  });

  it("asks for a reload when the page is not isolated (a soft navigation)", () => {
    expect(nodeSupport({ crossOriginIsolated: false })).toBe("not-isolated");
    expect(nodeSupport({ crossOriginIsolated: false, SharedArrayBuffer })).toBe("not-isolated");
  });

  it("is unsupported when the browser knows nothing of isolation or has no SharedArrayBuffer", () => {
    expect(nodeSupport({})).toBe("unsupported");
    expect(nodeSupport({ crossOriginIsolated: true })).toBe("unsupported");
  });
});

describe("fileTree", () => {
  it("mounts package.json with express 4 and the given server.js", () => {
    const tree = fileTree("console.log(1)");
    const pkg = tree["package.json"];
    const server = tree["server.js"];
    expect(pkg && "file" in pkg && pkg.file).toBeTruthy();
    expect(server && "file" in server && "contents" in server.file && server.file.contents).toBe("console.log(1)");
    const parsed = JSON.parse(PACKAGE_JSON) as { dependencies: Record<string, string> };
    expect(parsed.dependencies.express).toMatch(/^\^4/);
    expect(pkg && "file" in pkg && "contents" in pkg.file && pkg.file.contents).toBe(PACKAGE_JSON);
  });

  it("listens on port 3000, the port the request script calls", () => {
    expect(SERVER_PORT).toBe(3000);
  });
});

describe("formatBody", () => {
  it("pretty-prints a JSON body", () => {
    expect(formatBody("application/json; charset=utf-8", '{"message":"hello"}')).toBe('{\n  "message": "hello"\n}');
  });

  it("leaves a body that only claims to be JSON as it is", () => {
    expect(formatBody("application/json", "not json")).toBe("not json");
  });

  it("leaves other content types as they are", () => {
    expect(formatBody("text/html", "<p>hi</p>")).toBe("<p>hi</p>");
    expect(formatBody(null, '{"a":1}')).toBe('{"a":1}');
  });
});

describe("stripAnsi", () => {
  it("removes colour and cursor sequences", () => {
    expect(stripAnsi("\x1b[32mok\x1b[0m\x1b[?25h done")).toBe("ok done");
  });
});

describe("onPortEvent", () => {
  const installing = { state: "installing", error: null, ready: true } as const;

  it("is running when port 3000 opens and stopped when it closes", () => {
    const running = onPortEvent(installing, 3000, "open");
    expect(running.state).toBe("running");
    expect(onPortEvent(running, 3000, "close").state).toBe("stopped");
  });

  it("ignores other ports and keeps a failure", () => {
    expect(onPortEvent(installing, 5173, "open")).toBe(installing);
    const failed = { state: "failed", error: "x", ready: false } as const;
    expect(onPortEvent(failed, 3000, "open")).toBe(failed);
  });
});

describe("NodeTab", () => {
  it("imports and server-renders without touching window (it shows the loading line)", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { NodeTab } = await import("@/components/playground/NodeTab");
    const html = renderToStaticMarkup(createElement(NodeTab, { lang: "en", initialCode: null }));
    expect(html).toContain("Loading");
  });
});

describe("lockTerminalFocus", () => {
  it("keeps Tab out of the output-only terminal, so keyboard users can leave it", () => {
    const textarea = { attrs: {} as Record<string, string>, setAttribute(k: string, v: string) { this.attrs[k] = v; } };
    let handler: ((e: { key: string }) => boolean) | undefined;
    lockTerminalFocus({ textarea, attachCustomKeyEventHandler: (h) => (handler = h) });
    expect(textarea.attrs.tabindex).toBe("-1");
    expect(handler?.({ key: "Tab" })).toBe(false);
    expect(handler?.({ key: "a" })).toBe(true);
  });
});
