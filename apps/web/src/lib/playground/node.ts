import { t } from "@/lib/i18n";
/**
 * The Node tab's engine: a StackBlitz WebContainer running the learner's Express server.
 *
 * WebContainer.boot can run once per page, so the session lives at module level and is
 * shared by every mount of NodeTab (StrictMode, tab switches). Each mount subscribes with
 * its own terminal; the session replays its output buffer and status to it.
 *
 * Nothing here touches `window` at import time: @webcontainer/api is imported inside start().
 */
import type { FileSystemTree, WebContainer, WebContainerProcess } from "@webcontainer/api";
import { buildRequestScript, parseRequestOutput, type RequestInput, type RequestResult } from "./request";

export const SERVER_PORT = 3000;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_BUFFER = 200_000;
/** WebContainer.boot never rejects when its iframe is blocked (CSP, browser): give up after this. */
const BOOT_TIMEOUT_MS = 60_000;
/** After the server starts, how long to wait for port 3000 before saying it isn't listening. */
const LISTEN_GRACE_MS = 5_000;

export const PACKAGE_JSON = JSON.stringify(
  {
    name: "playground",
    version: "1.0.0",
    private: true,
    scripts: { start: "node server.js" },
    dependencies: { express: "^4.21.2" },
  },
  null,
  2,
);

export type NodeSupport = "ok" | "not-isolated" | "unsupported";

/** Pure: can this page run a WebContainer? A soft navigation lands without the isolation headers. */
/**
 * The terminal only shows output (stdin is off), but xterm's hidden textarea still takes focus
 * and swallows Tab, trapping keyboard users (WCAG 2.1.2). Take it out of the Tab order and let
 * Tab through.
 */
export function lockTerminalFocus(term: {
  textarea?: { setAttribute(name: string, value: string): void } | undefined;
  attachCustomKeyEventHandler(handler: (e: { key: string }) => boolean): void;
}): void {
  term.textarea?.setAttribute("tabindex", "-1");
  term.attachCustomKeyEventHandler((e) => e.key !== "Tab");
}

export function nodeSupport(win: { crossOriginIsolated?: boolean; SharedArrayBuffer?: unknown }): NodeSupport {
  if (win.crossOriginIsolated === false) return "not-isolated";
  if (win.crossOriginIsolated === true && typeof win.SharedArrayBuffer === "function") return "ok";
  return "unsupported";
}

/** The files mounted into the container. */
export function fileTree(serverCode: string): FileSystemTree {
  return {
    "package.json": { file: { contents: PACKAGE_JSON } },
    "server.js": { file: { contents: serverCode } },
  };
}

/** Pretty-prints a JSON body; anything else (or JSON that doesn't parse) is shown as it came. */
export function formatBody(contentType: string | null, body: string): string {
  if (!contentType || !/\bjson\b/i.test(contentType)) return body;
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

/** Terminal escape sequences (colours, cursor moves) a pty adds around the output. */
export function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g, "");
}

/**
 * - booting: the container is starting.
 * - installing: npm install, then the server starting.
 * - running: something listens on port 3000.
 * - stopped: the server closed the port (a restart after Save, or a crash; see the terminal).
 * - failed: the container or npm install failed.
 */
export type NodeState = "booting" | "installing" | "running" | "stopped" | "failed";
export type NodeStatus = { state: NodeState; error: string | null; ready: boolean };

/** Pure: the next status after a port event on the server's port. Other ports are ignored. */
export function onPortEvent(status: NodeStatus, port: number, type: "open" | "close"): NodeStatus {
  if (port !== SERVER_PORT || status.state === "failed") return status;
  return { ...status, state: type === "open" ? "running" : "stopped" };
}

export type NodeListener = { output?(data: string): void; status?(status: NodeStatus): void };

export type NodeSession = {
  /** The code in the editor, kept here so a remounted tab gets the learner's draft back. */
  draft: string | null;
  getStatus(): NodeStatus;
  /** Replays the output so far and the current status, then streams. Returns the unsubscribe. */
  subscribe(listener: NodeListener): () => void;
  /** Writes server.js; `node --watch` restarts the server. Before the mount, it replaces what will be mounted. */
  writeServer(code: string): Promise<void>;
  runRequest(input: RequestInput): Promise<RequestResult>;
  resize(cols: number, rows: number): void;
  teardown(): void;
};

let current: NodeSession | null = null;

/** The page's one session, started on first call. `code` is used only by that first call. */
export function getNodeSession(code: string, size: { cols: number; rows: number }): NodeSession {
  current ??= createSession(code, size);
  return current;
}

/** The session if one was started (for a remounted tab), without starting one. */
export function peekNodeSession(): NodeSession | null {
  return current;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function createSession(initialCode: string, initialSize: { cols: number; rows: number }): NodeSession {
  let code = initialCode;
  let size = initialSize;
  let status: NodeStatus = { state: "booting", error: null, ready: false };
  let buffer = "";
  let wc: WebContainer | null = null;
  let server: WebContainerProcess | null = null;
  let tornDown = false;
  const listeners = new Set<NodeListener>();
  const unsubs: (() => void)[] = [];

  const emit = (data: string) => {
    buffer = (buffer + data).slice(-MAX_BUFFER);
    for (const l of listeners) l.output?.(data);
  };
  const setStatus = (next: NodeStatus) => {
    status = next;
    for (const l of listeners) l.status?.(status);
  };
  const sink = () => new WritableStream<string>({ write: (d) => emit(d) });

  async function start() {
    const { WebContainer } = await import("@webcontainer/api");
    // require-corp matches the header /playground sends (lib/playground/headers.ts).
    let bootTimer: ReturnType<typeof setTimeout> | undefined;
    wc = await Promise.race([
      WebContainer.boot({ coep: "require-corp", workdirName: "playground" }),
      new Promise<never>((_, reject) => {
        bootTimer = setTimeout(() => reject(new Error("the WebContainer did not start within a minute")), BOOT_TIMEOUT_MS);
      }),
    ]).finally(() => clearTimeout(bootTimer));
    if (tornDown) {
      wc.teardown();
      return;
    }
    unsubs.push(
      wc.on("port", (port, type) => setStatus(onPortEvent(status, port, type))),
      wc.on("server-ready", (port) => setStatus(onPortEvent(status, port, "open"))),
      wc.on("error", (e) => emit(`\r\n\x1b[31m${e.message}\x1b[0m\r\n`)),
    );
    const mounted = code;
    await wc.mount(fileTree(mounted));
    setStatus({ state: "installing", error: null, ready: true });
    // A Save made while mounting.
    if (code !== mounted) await wc.fs.writeFile("server.js", code);

    emit("\x1b[2m$ npm install\x1b[0m\r\n");
    const install = await wc.spawn("npm", ["install", "--no-audit", "--no-fund"], { terminal: size });
    void install.output.pipeTo(sink()).catch(() => {});
    const installed = await install.exit;
    if (installed !== 0) throw new Error(`npm install exited with code ${installed}`);
    if (tornDown) return;

    emit("\x1b[2m$ node --watch server.js\x1b[0m\r\n");
    server = await wc.spawn("node", ["--watch", "server.js"], { terminal: size });
    void server.output.pipeTo(sink()).catch(() => {});
    // Code that never listens on 3000 (a syntax error, a lesson fragment) fires no port event.
    setTimeout(() => {
      if (!tornDown && status.state === "installing") setStatus({ ...status, state: "stopped" });
    }, LISTEN_GRACE_MS);
    void server.exit.then((exitCode) => {
      if (tornDown) return;
      emit(`\r\n\x1b[2mnode exited with code ${exitCode}\x1b[0m\r\n`);
      if (status.state !== "failed") setStatus({ ...status, state: "stopped" });
    });
  }

  start().catch((e: unknown) => {
    if (tornDown) return;
    const error = errorText(e);
    emit(`\r\n\x1b[31m${error}\x1b[0m\r\n`);
    setStatus({ ...status, state: "failed", error });
  });

  const session: NodeSession = {
    draft: null,
    getStatus: () => status,
    subscribe(listener) {
      listeners.add(listener);
      if (buffer) listener.output?.(buffer);
      listener.status?.(status);
      return () => {
        listeners.delete(listener);
      };
    },
    async writeServer(next) {
      code = next;
      if (wc && status.ready) await wc.fs.writeFile("server.js", next);
    },
    async runRequest(input) {
      const built = buildRequestScript(input, SERVER_PORT);
      if (!built.ok) return { error: built.error };
      if (status.state === "failed") return { error: `Node could not start: ${status.error ?? ""}` };
      if (!wc || !status.ready) return { error: t("en", "playground.node.notReady") };
      // A wide terminal, so the pty never wraps the one JSON line the script prints.
      const proc = await wc.spawn("node", ["-e", built.script], { terminal: { cols: 10_000, rows: 24 } });
      let out = "";
      const drained = proc.output.pipeTo(new WritableStream<string>({ write: (d) => void (out += d) })).catch(() => {});
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = await Promise.race([
        proc.exit.then(() => false),
        new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(true), REQUEST_TIMEOUT_MS))),
      ]);
      clearTimeout(timer);
      if (timedOut) proc.kill();
      // Output can still arrive after the exit; give the stream a moment to finish.
      await Promise.race([drained, new Promise((r) => setTimeout(r, 300))]);
      const result = parseRequestOutput(stripAnsi(out));
      if (timedOut && "error" in result) return { error: t("en", "playground.node.timeout", { seconds: REQUEST_TIMEOUT_MS / 1000 }) };
      return result;
    },
    resize(cols, rows) {
      if (cols < 2 || rows < 2) return;
      size = { cols, rows };
      server?.resize(size);
    },
    teardown() {
      tornDown = true;
      for (const u of unsubs) u();
      server?.kill();
      wc?.teardown();
      listeners.clear();
      if (current === session) current = null;
    },
  };
  return session;
}
