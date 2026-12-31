"use client";

import { t } from "@/lib/i18n";
import type { DbName } from "@/lib/playground/dbName";
import { writeHandoff } from "@/lib/playground/storage";

/**
 * Takes a lesson's code to the playground. A full load (location.assign), not the router: the
 * playground's isolation headers only arrive with a new document.
 */
export function OpenInPlayground({ tab, code, db }: { tab: "sql" | "node"; code: string; db?: DbName }) {
  const open = () => {
    try {
      writeHandoff(sessionStorage, { tab, code, db });
    } catch {
      // storage blocked: the playground opens without the code
    }
    location.assign(`/playground?tab=${tab}`);
  };
  return (
    <button
      type="button"
      onClick={open}
      className="ring-focus press-colors rounded-md px-1.5 py-0.5 text-xs text-muted transition-colors hover:bg-surface-2 hover:text-fg"
    >
      {t("en", "playground.open")}
    </button>
  );
}
