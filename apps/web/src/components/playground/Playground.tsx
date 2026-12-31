"use client";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { t, type Lang } from "@/lib/i18n";
import { takeHandoff, type Handoff } from "@/lib/playground/storage";
import { LocalTab } from "./LocalTab";
import { SqlTab } from "./SqlTab";

const NodeTab = dynamic(() => import("./NodeTab").then((m) => m.NodeTab), {
  ssr: false,
  loading: () => <p className="text-sm text-subtle">{t("en", "playground.loading")}</p>,
});

const TABS = ["sql", "node", "local"] as const;
export type Tab = (typeof TABS)[number];

/** The tab to open and the code each editor starts with; a lesson's handoff beats `?tab=`. */
export function pickInitial(handoff: Handoff | null, initialTab: Tab) {
  return {
    tab: handoff?.tab ?? initialTab,
    sqlCode: handoff?.tab === "sql" ? handoff.code : null,
    // A lesson's block with no database, or one we don't have, runs on the sample.
    sqlDb: handoff?.tab === "sql" ? (handoff.db ?? "sample") : null,
    nodeCode: handoff?.tab === "node" ? handoff.code : null,
  };
}

export function Playground({ lang, initialTab }: { lang: Lang; initialTab: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  // A tab mounts when first opened and then stays, so the database and the Node server survive switching.
  const [opened, setOpened] = useState<Tab[]>([initialTab]);
  // null until the handoff has been read; the editors wait for it.
  const [start, setStart] = useState<ReturnType<typeof pickInitial> | null>(null);
  const read = useRef(false);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  function open(next: Tab) {
    setTab(next);
    setOpened((seen) => (seen.includes(next) ? seen : [...seen, next]));
  }

  useEffect(() => {
    // Reading removes the handoff, so only once, even when React runs the effect twice.
    if (read.current) return;
    read.current = true;
    let handoff: Handoff | null = null;
    try {
      handoff = takeHandoff(window.sessionStorage);
    } catch {
      // Storage blocked: nothing was handed over.
    }
    const picked = pickInitial(handoff, initialTab);
    setStart(picked);
    setTab(picked.tab);
    setOpened([picked.tab]);
  }, [initialTab]);

  // Arrows only move focus; Enter or Space opens, so passing over Node doesn't start it.
  function onKey(e: KeyboardEvent, i: number) {
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    buttons.current[(to + TABS.length) % TABS.length]?.focus();
  }

  function panel(name: Tab) {
    if (!opened.includes(name)) return null;
    if (name === "local") return <LocalTab lang={lang} />;
    if (!start) return <p className="text-sm text-subtle">{t(lang, "playground.loading")}</p>;
    return name === "sql" ? <SqlTab lang={lang} initialCode={start.sqlCode} initialDb={start.sqlDb} /> : <NodeTab lang={lang} initialCode={start.nodeCode} />;
  }

  return (
    <div className="min-w-0">
      <div role="tablist" aria-label={t(lang, "playground.tabs")} className="flex flex-wrap gap-1 border-b border-border">
        {TABS.map((name, i) => (
          <button
            key={name}
            ref={(el) => {
              buttons.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`playground-tab-${name}`}
            aria-controls={`playground-panel-${name}`}
            aria-selected={tab === name}
            tabIndex={tab === name ? 0 : -1}
            onClick={() => open(name)}
            onKeyDown={(e) => onKey(e, i)}
            className={`ring-focus -mb-px rounded-t-md border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
              tab === name ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg"
            }`}
          >
            {t(lang, `playground.tab.${name}`)}
          </button>
        ))}
      </div>
      {TABS.map((name) => (
        <div key={name} role="tabpanel" id={`playground-panel-${name}`} aria-labelledby={`playground-tab-${name}`} hidden={tab !== name} className="min-w-0 pt-5">
          {panel(name)}
        </div>
      ))}
    </div>
  );
}
