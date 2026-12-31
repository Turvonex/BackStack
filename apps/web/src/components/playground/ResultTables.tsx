"use client";
import { t, type Lang } from "@/lib/i18n";
import type { ResultTable } from "@/lib/tryit/sql";

/** One table per result; a wide one scrolls inside its own box. */
export function ResultTables({ lang, results, truncated = false }: { lang: Lang; results: ResultTable[]; truncated?: boolean }) {
  const tables = results.map((table, i) =>
    table.values.length === 0 ? (
      <p key={i} className="mt-3 text-[12.5px] text-subtle">{t(lang, "playground.sql.noRows")}</p>
    ) : (
      <div key={i} className="mt-3 max-w-full overflow-x-auto">
        <table className="border-collapse text-[13px]">
          <thead>
            <tr>
              {table.columns.map((c, n) => (
                <th key={n} className="border border-border bg-surface-2 px-2.5 py-1 text-left font-semibold">{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.values.map((row, r) => (
              <tr key={r}>
                {row.map((cell, n) => (
                  <td key={n} className="border border-border px-2.5 py-1 font-mono">{cell === null ? "NULL" : String(cell)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ),
  );
  return (
    <>
      {truncated ? <p className="mt-3 text-[12.5px] text-subtle">{t(lang, "playground.sql.truncated")}</p> : null}
      {tables}
    </>
  );
}
