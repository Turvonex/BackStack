/** Database names alone, so lesson pages don't pull in the seed SQL with them. */

/** A database the playground can build. `notes@N` is the course's notes app as of lesson N. */
export type DbName = "sample" | "bookshop" | "empty" | `notes@${number}`;

const LAST_LESSON = 47;

/** The name if it is one of ours, else null. */
export function parseDbName(value: unknown): DbName | null {
  if (value === "sample" || value === "bookshop" || value === "empty") return value;
  if (typeof value !== "string" || !/^notes@[1-9]\d?$/.test(value)) return null;
  return Number(value.slice("notes@".length)) <= LAST_LESSON ? (value as DbName) : null;
}
