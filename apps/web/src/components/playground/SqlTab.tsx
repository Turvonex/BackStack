"use client";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/Button";
import { fieldClass } from "@/components/tryit/Shared";
import { t, type Lang } from "@/lib/i18n";
import { NOTES_LESSONS, type DbName } from "@/lib/playground/databases";
import { isMissingTable, makePgSession } from "@/lib/playground/pgSession";
import { loadPglite } from "@/lib/playground/pglite";
import { makeSqlController, type SqlController, type SqlState } from "@/lib/playground/sqlController";
import { backupSaved, clearBackup, readSaved, readSqlBackup, saveQuery, STARTER_SQL } from "@/lib/playground/storage";
import { ResultTables } from "./ResultTables";

const SAVE_DELAY = 400;
const STARTING: SqlState = { ready: false, started: false, failed: null, batch: null };

function keep(query: string, db: DbName) {
  try {
    saveQuery(window.localStorage, query, db);
  } catch {
    // Storage blocked: the work just isn't kept.
  }
}

const openSession = (seed: string) => loadPglite().then((create) => makePgSession(create, seed));

/** The picker's choices; a lesson between two changes of the notes app is listed only while chosen. */
function choices(current: DbName): DbName[] {
  const lessons = new Set(NOTES_LESSONS);
  if (current.startsWith("notes@")) lessons.add(Number(current.slice("notes@".length)));
  return ["sample", "bookshop", "empty", ...[...lessons].sort((a, b) => a - b).map((n) => `notes@${n}` as const)];
}

function label(lang: Lang, db: DbName): string {
  if (db.startsWith("notes@")) return t(lang, "playground.sql.db.notes", { n: db.slice("notes@".length) });
  return t(lang, `playground.sql.db.${db}`);
}

/** Postgres on the chosen database. `initialCode` and `initialDb` (from a lesson) win over what was saved. */
export function SqlTab({ lang, initialCode, initialDb }: { lang: Lang; initialCode: string | null; initialDb: DbName | null }) {
  const [query, setQuery] = useState(initialCode ?? STARTER_SQL);
  const [db, setDb] = useState<DbName>(initialDb ?? "sample");
  const [{ ready, started, failed, batch }, setState] = useState(STARTING);
  const controller = useRef<SqlController | null>(null);
  // The learner's saved query and its database, kept aside when a lesson's code replaced it.
  const [backup, setBackup] = useState<{ code: string; db: DbName } | null>(null);
  // The picker's database and the editor's text, readable from the delayed save and the picker.
  const dbRef = useRef(db);
  const queryRef = useRef(query);
  // False while the editor shows a lesson's code the learner hasn't touched: it is never saved.
  const own = useRef(initialCode === null);
  // Only the learner's own edits are saved, so opening a lesson's code doesn't overwrite saved work.
  const unsaved = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    if (unsaved.current === null) return;
    keep(unsaved.current, dbRef.current);
    unsaved.current = null;
  }, []);

  useEffect(() => {
    if (initialCode !== null) {
      try {
        backupSaved(window.localStorage, "sql");
        setBackup(readSqlBackup(window.localStorage));
      } catch {
        // Storage blocked: nothing was saved to keep.
      }
      return;
    }
    try {
      const saved = readSaved(window.localStorage).code;
      queryRef.current = saved;
      setQuery(saved);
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
    let first: DbName = initialDb ?? "sample";
    if (initialDb === null) {
      try {
        first = readSaved(window.localStorage).db;
      } catch {
        // Storage blocked: the sample.
      }
    }
    dbRef.current = first;
    setDb(first);
    setState(STARTING);
    const made = makeSqlController({
      open: openSession,
      db: first,
      save: keep,
      onChange: setState,
    });
    controller.current = made;
    return () => made.close();
  }, [initialDb]);

  function show(text: string) {
    own.current = true;
    queryRef.current = text;
    setQuery(text);
  }

  function edit(text: string) {
    show(text);
    unsaved.current = text;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY);
  }

  function run() {
    void controller.current?.run(query);
  }

  function choose(next: DbName) {
    dbRef.current = next;
    setDb(next);
    // The choice is saved with the query, so a delayed save has nothing left to do.
    const text = own.current ? queryRef.current : null;
    if (text !== null) {
      clearTimeout(timer.current);
      unsaved.current = null;
    }
    void controller.current?.switchTo(next, text);
  }

  /** Puts a whole query in the editor with the database it runs on, and saves the two as a pair. */
  function replace(text: string, name: DbName) {
    show(text);
    if (name !== dbRef.current) return choose(name);
    clearTimeout(timer.current);
    unsaved.current = null;
    keep(text, name);
  }

  // Also while a database is being rebuilt, so the wait is shown and announced.
  const starting = !ready && !failed;

  function onKey(e: KeyboardEvent) {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      run();
    }
  }

  return (
    <div className="min-w-0">
      <p className="text-sm text-muted">{t(lang, "playground.sql.intro")}</p>
      <label className="mt-3 flex w-fit max-w-full flex-col gap-1 text-xs text-muted">
        {t(lang, "playground.sql.database")}
        <select
          value={db}
          // Only until Postgres first starts: a disabled select would drop keyboard focus on every switch.
          disabled={!started}
          onChange={(e) => choose(e.target.value as DbName)}
          className="ring-focus max-w-full rounded-[10px] border border-border bg-surface-2 px-3 py-1.5 text-[13.5px] text-fg disabled:opacity-60"
        >
          {choices(db).map((name) => (
            <option key={name} value={name}>
              {label(lang, name)}
            </option>
          ))}
        </select>
      </label>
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
        <Button variant="primary" size="sm" disabled={!ready} onClick={run}>
          {t(lang, starting ? "playground.sql.starting" : "playground.sql.run")}
        </Button>
        <span className="text-xs text-subtle">{t(lang, "playground.sql.runHint")}</span>
        <Button variant="secondary" size="sm" disabled={!ready && failed !== "rebuild"} onClick={() => void controller.current?.reset()}>
          {t(lang, "playground.sql.reset")}
        </Button>
        <Button
          variant="quiet"
          size="sm"
          onClick={() => {
            if (query !== STARTER_SQL && !window.confirm(t(lang, "playground.starterConfirm"))) return;
            replace(STARTER_SQL, "sample");
          }}
        >
          {t(lang, "playground.sql.starter")}
        </Button>
        {backup !== null ? (
          <Button
            variant="quiet"
            size="sm"
            onClick={() => {
              // The saved query goes back to the database it was written for.
              replace(backup.code, backup.db);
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
        {starting ? <p className="sr-only">{t(lang, "playground.sql.starting")}</p> : null}
        {failed ? <p className="mt-3 text-sm text-err">{t(lang, failed === "load" ? "playground.sql.failed" : "playground.sql.rebuildFailed")}</p> : null}
        {batch?.error ? <code className="mt-3 block whitespace-pre-wrap break-words text-[13px] text-err">{batch.error}</code> : null}
        {isMissingTable(batch?.error ?? null) ? <p className="mt-1.5 text-[12.5px] text-subtle">{t(lang, "playground.sql.noTable")}</p> : null}
        {batch && batch.changes > 0 ? <p className="mt-3 text-sm text-muted">{t(lang, "playground.sql.changed", { n: batch.changes })}</p> : null}
        {batch && !batch.error && batch.changes === 0 && batch.results.length === 0 ? (
          <p className="mt-3 text-sm text-muted">{t(lang, "playground.sql.done")}</p>
        ) : null}
      </div>
      {batch ? <ResultTables lang={lang} results={batch.results} truncated={batch.truncated} /> : null}
    </div>
  );
}
