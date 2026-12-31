"use client";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/Button";
import { fieldClass } from "@/components/tryit/Shared";
import { t, type Lang } from "@/lib/i18n";
import { isMissingTable, loadSqlSession, type SqlBatch, type SqlSession } from "@/lib/playground/sqlSession";
import { backupSaved, clearBackup, readBackup, readSql, saveSql, STARTER_SQL } from "@/lib/playground/storage";
import { ResultTables } from "./ResultTables";

const SAVE_DELAY = 400;

/** A SQLite session on the sample database. `initialCode` (from a lesson) wins over the saved query. */
export function SqlTab({ lang, initialCode }: { lang: Lang; initialCode: string | null }) {
  const [query, setQuery] = useState(initialCode ?? STARTER_SQL);
  const [session, setSession] = useState<SqlSession | null>(null);
  const [failed, setFailed] = useState(false);
  const [batch, setBatch] = useState<SqlBatch | null>(null);
  // The learner's saved query, kept aside when a lesson's code replaced it.
  const [backup, setBackup] = useState<string | null>(null);
  // Only the learner's own edits are saved, so opening a lesson's code doesn't overwrite saved work.
  const unsaved = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    if (unsaved.current === null) return;
    try {
      saveSql(window.localStorage, unsaved.current);
    } catch {
      // Storage blocked: the work just isn't kept.
    }
    unsaved.current = null;
  }, []);

  useEffect(() => {
    if (initialCode !== null) {
      try {
        backupSaved(window.localStorage, "sql");
        setBackup(readBackup(window.localStorage, "sql"));
      } catch {
        // Storage blocked: nothing was saved to keep.
      }
      return;
    }
    try {
      setQuery(readSql(window.localStorage));
    } catch {
      // Storage blocked: keep the starter.
    }
  }, [initialCode]);

  useEffect(() => {
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [flush]);

  useEffect(() => {
    let gone = false;
    let opened: SqlSession | null = null;
    loadSqlSession().then(
      (s) => {
        if (gone) return s.close();
        opened = s;
        setSession(s);
      },
      () => {
        if (!gone) setFailed(true);
      },
    );
    return () => {
      gone = true;
      opened?.close();
    };
  }, []);

  function edit(text: string) {
    setQuery(text);
    unsaved.current = text;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY);
  }

  function run() {
    if (session) setBatch(session.exec(query));
  }

  function reset() {
    session?.reset();
    setBatch(null);
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      run();
    }
  }

  return (
    <div className="min-w-0">
      <p className="text-sm text-muted">{t(lang, "playground.sql.intro")}</p>
      <textarea
        aria-label={t(lang, "playground.sql.editor")}
        rows={10}
        value={query}
        onChange={(e) => edit(e.target.value)}
        onKeyDown={onKey}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        className={`mt-3 ${fieldClass}`}
      />
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <Button variant="primary" size="sm" disabled={!session} onClick={run}>
          {t(lang, "playground.sql.run")}
        </Button>
        <span className="text-xs text-subtle">{t(lang, "playground.sql.runHint")}</span>
        <Button variant="secondary" size="sm" disabled={!session} onClick={reset}>
          {t(lang, "playground.sql.reset")}
        </Button>
        <Button
          variant="quiet"
          size="sm"
          onClick={() => {
            if (query !== STARTER_SQL && !window.confirm(t(lang, "playground.starterConfirm"))) return;
            edit(STARTER_SQL);
          }}
        >
          {t(lang, "playground.sql.starter")}
        </Button>
        {backup !== null ? (
          <Button
            variant="quiet"
            size="sm"
            onClick={() => {
              edit(backup);
              try {
                clearBackup(window.localStorage, "sql");
              } catch {
                // nothing to clear
              }
              setBackup(null);
            }}
          >
            {t(lang, "playground.sql.restore")}
          </Button>
        ) : null}
        <span className="ml-auto text-xs text-subtle">{t(lang, "playground.saved")}</span>
      </div>
      <div aria-live="polite">
        {failed ? <p className="mt-3 text-sm text-err">{t(lang, "playground.sql.failed")}</p> : null}
        {!session && !failed ? <p className="mt-3 text-sm text-subtle">{t(lang, "playground.loading")}</p> : null}
        {batch?.error ? <code className="mt-3 block whitespace-pre-wrap break-words text-[13px] text-err">{batch.error}</code> : null}
        {isMissingTable(batch?.error ?? null) ? <p className="mt-1.5 text-[12.5px] text-subtle">{t(lang, "playground.sql.noTable")}</p> : null}
        {batch && batch.changes > 0 ? <p className="mt-3 text-sm text-muted">{t(lang, "playground.sql.changed", { n: batch.changes })}</p> : null}
        {batch && !batch.error && batch.changes === 0 && batch.results.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t(lang, "playground.sql.done")}</p>
        ) : null}
      </div>
      {batch ? <ResultTables lang={lang} results={batch.results} /> : null}
    </div>
  );
}
