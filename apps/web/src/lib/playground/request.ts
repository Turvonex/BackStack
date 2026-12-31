/**
 * The request box runs inside the WebContainer: `node -e <script>` fetches the learner's
 * server on localhost and prints one JSON line. Calling the preview URL from the page
 * instead would be a cross-origin request the learner's server would have to allow.
 */

export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type Method = (typeof METHODS)[number];
export type RequestInput = { method: string; path: string; body: string };
export type RequestResult = { status: number; contentType: string | null; body: string } | { error: string };

const MARK = "__bs_response__";

export function buildRequestScript(
  input: RequestInput,
  port = 3000,
): { ok: true; script: string } | { ok: false; error: string } {
  const method = input.method.toUpperCase();
  if (!(METHODS as readonly string[]).includes(method)) return { ok: false, error: `Unknown method ${input.method}` };
  const path = input.path.trim().startsWith("/") ? input.path.trim() : `/${input.path.trim()}`;
  const sendsBody = method !== "GET" && method !== "DELETE" && input.body.trim() !== "";
  if (sendsBody) {
    try {
      JSON.parse(input.body);
    } catch {
      return { ok: false, error: "The body must be valid JSON" };
    }
  }
  // Every value goes in as a JSON literal, so nothing the learner types runs as code.
  const options = JSON.stringify(
    sendsBody ? { method, headers: { "content-type": "application/json" }, body: input.body } : { method },
  );
  const url = JSON.stringify(`http://localhost:${port}${path}`);
  const script = [
    `const mark = ${JSON.stringify(MARK)};`,
    `fetch(${url}, ${options})`,
    `.then(async (r) => console.log(mark + JSON.stringify({ status: r.status, contentType: r.headers.get("content-type"), body: await r.text() })))`,
    `.catch((e) => console.log(mark + JSON.stringify({ error: String(e && e.cause && e.cause.code === "ECONNREFUSED" ? "The server is not running (ECONNREFUSED)" : (e && e.message) || e) })));`,
  ].join("\n");
  return { ok: true, script };
}

/** Reads the line the script printed; any other output (npm notices, crashes) is an error. */
export function parseRequestOutput(text: string): RequestResult {
  const line = text.split("\n").find((l) => l.includes(MARK));
  if (!line) return { error: text.trim().slice(0, 300) || "No response" };
  try {
    const value = JSON.parse(line.slice(line.indexOf(MARK) + MARK.length)) as Record<string, unknown>;
    if (typeof value.error === "string") return { error: value.error };
    if (typeof value.status === "number" && typeof value.body === "string") {
      return { status: value.status, contentType: typeof value.contentType === "string" ? value.contentType : null, body: value.body };
    }
  } catch {
    // fall through
  }
  return { error: "Could not read the response" };
}
