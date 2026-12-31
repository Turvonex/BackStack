"use client";

import "@xterm/xterm/css/xterm.css";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import type { ITheme, Terminal } from "@xterm/xterm";
import { Button } from "@/components/ui/Button";
import { fieldClass } from "@/components/tryit/Shared";
import { t, type Lang } from "@/lib/i18n";
import {
  formatBody,
  getNodeSession,
  nodeSupport,
  peekNodeSession,
  type NodeSession,
  lockTerminalFocus,
  type NodeStatus,
  type NodeSupport,
} from "@/lib/playground/node";
import { METHODS, type RequestResult } from "@/lib/playground/request";
import { backupSaved, clearBackup, readBackup, readNodeFiles, saveNodeFiles, STARTER_SERVER } from "@/lib/playground/storage";

const STOPPED_TEXT = t("en", "playground.node.stopped");

/** xterm colours from the site's tokens, so the terminal follows the light and dark themes. */
function terminalTheme(): ITheme {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const fg = v("--fg", "#ece8e1");
  return {
    background: v("--surface-2", "#262a2f"),
    foreground: fg,
    cursor: fg,
    cursorAccent: v("--surface-2", "#262a2f"),
    selectionBackground: v("--border-strong", "#3a3f46"),
  };
}

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The editor's starting text: the draft from an earlier mount, then the lesson's code, then the saved file. */
function firstCode(initialCode: string | null): string {
  if (typeof window === "undefined") return initialCode ?? STARTER_SERVER;
  const draft = peekNodeSession()?.draft;
  if (draft != null) return draft;
  if (initialCode !== null) return initialCode;
  const store = storage();
  return store ? readNodeFiles(store)["server.js"] : STARTER_SERVER;
}

export function NodeTab({ lang, initialCode }: { lang: Lang; initialCode: string | null }) {
  const id = useId();
  const [support, setSupport] = useState<NodeSupport | "pending">("pending");
  const [code, setCode] = useState(() => firstCode(initialCode));
  const [status, setStatus] = useState<NodeStatus>({ state: "booting", error: null, ready: false });
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // The learner's saved server.js, kept aside when a lesson's code replaced it.
  const [backup, setBackup] = useState<string | null>(null);
  const termBox = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<NodeSession | null>(null);
  const codeRef = useRef(code);
  codeRef.current = code;

  useEffect(() => {
    setSupport(nodeSupport(window));
  }, []);

  useEffect(() => {
    if (initialCode === null) return;
    const store = storage();
    if (!store) return;
    backupSaved(store, "node");
    setBackup(readBackup(store, "node"));
  }, [initialCode]);

  // A handoff that arrives after the first render (Playground reads it on mount) replaces the editor text.
  const lastInitial = useRef(initialCode);
  useEffect(() => {
    if (initialCode === null || initialCode === lastInitial.current) return;
    lastInitial.current = initialCode;
    setCode(initialCode);
    if (sessionRef.current) {
      sessionRef.current.draft = initialCode;
      void sessionRef.current.writeServer(initialCode);
    }
  }, [initialCode]);

  // Boot (once per page), terminal, resizing and theme. Everything browser-only loads here.
  useEffect(() => {
    if (support !== "ok") return;
    const box = termBox.current;
    if (!box) return;
    let cancelled = false;
    const cleanups: (() => void)[] = [];

    void (async () => {
      let xterm: [typeof import("@xterm/xterm"), typeof import("@xterm/addon-fit")];
      try {
        xterm = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]);
      } catch (e) {
        if (!cancelled) setStatus({ state: "failed", error: e instanceof Error ? e.message : String(e), ready: false });
        return;
      }
      const [{ Terminal }, { FitAddon }] = xterm;
      if (cancelled) return;
      const term: Terminal = new Terminal({
        convertEol: true,
        disableStdin: true,
        cursorBlink: false,
        fontSize: 13,
        fontFamily:
          getComputedStyle(document.documentElement).getPropertyValue("--font-mono").trim() ||
          "ui-monospace, SFMono-Regular, Menlo, monospace",
        minimumContrastRatio: 4.5,
        scrollback: 5000,
        theme: terminalTheme(),
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(box);
      lockTerminalFocus(term);
      cleanups.push(() => term.dispose());

      const refit = () => {
        if (box.clientWidth === 0 || box.clientHeight === 0) return; // hidden tab
        try {
          fit.fit();
        } catch {
          return;
        }
        sessionRef.current?.resize(term.cols, term.rows);
      };
      refit();

      const session = getNodeSession(codeRef.current, { cols: Math.max(term.cols, 20), rows: Math.max(term.rows, 5) });
      sessionRef.current = session;
      // The session may have booted with other code (an earlier mount); the editor text wins.
      session.draft = codeRef.current;
      cleanups.push(
        session.subscribe({
          output: (d) => term.write(d),
          status: (s) => setStatus(s),
        }),
      );

      const ro = new ResizeObserver(refit);
      ro.observe(box);
      cleanups.push(() => ro.disconnect());

      const retheme = () => {
        term.options.theme = terminalTheme();
      };
      const mo = new MutationObserver(retheme);
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", retheme);
      cleanups.push(() => {
        mo.disconnect();
        mq.removeEventListener("change", retheme);
      });
    })();

    return () => {
      cancelled = true;
      for (const c of cleanups.reverse()) c();
      // The session stays: WebContainer.boot runs once per page.
    };
  }, [support]);

  function edit(next: string) {
    setCode(next);
    setSaved(false);
    if (sessionRef.current) sessionRef.current.draft = next;
  }

  async function save(next = code) {
    if (next !== code) edit(next);
    const store = storage();
    if (store) saveNodeFiles(store, { "server.js": next });
    try {
      await sessionRef.current?.writeServer(next);
      setSaveError(null);
      setSaved(true);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
    }
  }

  if (support === "pending") {
    return <p className="text-sm text-muted">{t(lang, "playground.loading")}</p>;
  }

  if (support === "not-isolated") {
    return (
      <Note>
        <p>{t(lang, "playground.node.notIsolated")}</p>
        <Button variant="primary" size="sm" className="mt-3" onClick={() => window.location.reload()}>
          {t(lang, "playground.node.reload")}
        </Button>
      </Note>
    );
  }

  if (support === "unsupported") {
    return (
      <Note>
        <p>{t(lang, "playground.node.unsupported")}</p>
      </Note>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">{t(lang, "playground.node.intro")}</p>

      {status.state === "failed" ? (
        <Note>
          <p>{t(lang, "playground.node.failed", { error: status.error ?? "" })}</p>
          <Button variant="primary" size="sm" className="mt-3" onClick={() => window.location.reload()}>
            {t(lang, "playground.node.reload")}
          </Button>
        </Note>
      ) : (
        <StatusLine lang={lang} status={status} />
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <label htmlFor={`${id}-code`} className="text-xs font-medium text-muted">
            {t(lang, "playground.node.editor")}
          </label>
          <textarea
            id={`${id}-code`}
            value={code}
            onChange={(e) => edit(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "Enter")) {
                e.preventDefault();
                void save();
              }
            }}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            rows={22}
            className={`${fieldClass} min-h-80 flex-1 font-mono`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" onClick={() => void save()}>
              {t(lang, "playground.node.save")}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                if (code !== STARTER_SERVER && !window.confirm(t(lang, "playground.starterConfirm"))) return;
                void save(STARTER_SERVER);
              }}
            >
              {t(lang, "playground.node.starter")}
            </Button>
            {backup !== null ? (
              <Button
                variant="quiet"
                size="sm"
                onClick={() => {
                  void save(backup);
                  const store = storage();
                  if (store) clearBackup(store, "node");
                  setBackup(null);
                }}
              >
                {t(lang, "playground.node.restore")}
              </Button>
            ) : null}
            <span aria-live="polite" className="text-xs text-subtle">
              {saveError ? <span className="text-err">{saveError}</span> : saved ? t(lang, "playground.saved") : ""}
            </span>
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <span id={`${id}-term`} className="text-xs font-medium text-muted">
            {t(lang, "playground.node.terminal")}
          </span>
          <div
            role="region"
            aria-labelledby={`${id}-term`}
            className="min-h-80 flex-1 overflow-hidden rounded-[10px] border border-border bg-surface-2 p-2"
          >
            <div ref={termBox} className="h-full min-h-76 w-full" />
          </div>
        </div>
      </div>

      <RequestBox lang={lang} session={sessionRef} />
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-border bg-surface p-4 text-sm">{children}</div>;
}

function StatusLine({ lang, status }: { lang: Lang; status: NodeStatus }) {
  const text =
    status.state === "booting"
      ? t(lang, "playground.node.booting")
      : status.state === "installing"
        ? t(lang, "playground.node.installing")
        : status.state === "running"
          ? t(lang, "playground.node.running")
          : status.state === "stopped"
            ? STOPPED_TEXT
            : t(lang, "playground.node.failed", { error: status.error ?? "" }); // failed shows a Note instead
  const dot =
    status.state === "running"
      ? "bg-ok"
      : status.state === "failed"
        ? "bg-err"
        : status.state === "stopped"
          ? "bg-warn"
          : "bg-subtle motion-safe:animate-pulse";
  return (
    <p role="status" className="flex items-center gap-2 font-mono text-xs text-muted">
      <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${dot}`} />
      {text}
    </p>
  );
}

function RequestBox({ lang, session }: { lang: Lang; session: RefObject<NodeSession | null> }) {
  const id = useId();
  const [method, setMethod] = useState<string>("GET");
  const [path, setPath] = useState("/");
  const [body, setBody] = useState('{ "text": "buy milk" }');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RequestResult | null>(null);
  const sendsBody = method !== "GET" && method !== "DELETE";

  async function send(e: FormEvent) {
    e.preventDefault();
    const s = session.current;
    if (!s) {
      setResult({ error: t(lang, "playground.node.notReady") });
      return;
    }
    setBusy(true);
    try {
      setResult(await s.runRequest({ method, path, body: sendsBody ? body : "" }));
    } catch (err) {
      setResult({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  const input = "ring-focus rounded-[10px] border border-border bg-surface-2 px-3 py-2 font-mono text-[13.5px] text-fg";

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-xl border border-border bg-surface p-4">
      <h2 id={`${id}-title`} className="mb-3 text-sm font-medium">
        {t(lang, "playground.node.request")}
      </h2>
      <form onSubmit={send} className="space-y-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t(lang, "playground.node.method")}
            <select value={method} onChange={(e) => setMethod(e.target.value)} className={input}>
              {METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-muted">
            {t(lang, "playground.node.path")}
            <input
              value={path}
              onChange={(e) => setPath(e.target.value)}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              className={input}
            />
          </label>
          <Button type="submit" variant="primary" size="md" loading={busy}>
            {t(lang, "playground.node.send")}
          </Button>
        </div>
        {sendsBody ? (
          <label className="flex flex-col gap-1 text-xs text-muted">
            {t(lang, "playground.node.body")}
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={3}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              className={fieldClass}
            />
          </label>
        ) : null}
      </form>

      <div aria-live="polite" className="mt-3">
        {result === null ? null : "error" in result ? (
          <p className="whitespace-pre-wrap break-words font-mono text-sm text-err">{result.error}</p>
        ) : (
          <div className="space-y-2">
            <p className="flex flex-wrap items-baseline gap-x-3 font-mono text-sm">
              <span className={result.status >= 500 ? "text-err" : result.status >= 400 ? "text-warn" : "text-ok"}>
                {t(lang, "playground.node.status", { status: result.status })}
              </span>
              {result.contentType ? <span className="text-xs text-subtle">{result.contentType}</span> : null}
            </p>
            <pre className="max-h-80 overflow-auto rounded-[10px] border border-border bg-surface-2 p-3 font-mono text-[13px] leading-[1.55] text-fg">
              {formatBody(result.contentType, result.body) || " "}
            </pre>
          </div>
        )}
      </div>
    </section>
  );
}
