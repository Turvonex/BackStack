import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildRequestScript, parseRequestOutput } from "./request";

let server: Server;
let port: number;

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      res.writeHead(req.method === "POST" ? 201 : 200, { "content-type": "application/json" });
      res.end(JSON.stringify({ method: req.method, url: req.url, type: req.headers["content-type"] ?? null, body }));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

const execFileAsync = promisify(execFile);
async function run(script: string): Promise<string> {
  return (await execFileAsync(process.execPath, ["-e", script], { encoding: "utf8", timeout: 20_000 })).stdout;
}

describe("buildRequestScript", () => {
  it("adds the leading slash and drops a GET body", async () => {
    const built = buildRequestScript({ method: "GET", path: "notes?x=1", body: '{"a":1}' }, port);
    if (!built.ok) throw new Error(built.error);
    const out = parseRequestOutput(await run(built.script));
    expect(out).toMatchObject({ status: 200, contentType: "application/json" });
    expect(JSON.parse((out as { body: string }).body)).toEqual({ method: "GET", url: "/notes?x=1", type: null, body: "" });
  });

  it("sends a JSON body on POST", async () => {
    const built = buildRequestScript({ method: "POST", path: "/notes", body: '{"text":"hi"}' }, port);
    if (!built.ok) throw new Error(built.error);
    const out = parseRequestOutput(await run(built.script)) as { status: number; body: string };
    expect(out.status).toBe(201);
    expect(JSON.parse(out.body)).toMatchObject({ type: "application/json", body: '{"text":"hi"}' });
  });

  it("refuses an unknown method and a body that is not JSON", () => {
    expect(buildRequestScript({ method: "TRACE", path: "/", body: "" })).toEqual({ ok: false, error: expect.stringMatching(/method/i) });
    expect(buildRequestScript({ method: "POST", path: "/", body: "{nope" })).toEqual({ ok: false, error: expect.stringMatching(/JSON/) });
  });

  it("keeps the path inside the script as data", async () => {
    const built = buildRequestScript({ method: "GET", path: '/"); process.exit(9); ("', body: "" }, port);
    if (!built.ok) throw new Error(built.error);
    await expect(run(built.script)).resolves.toContain("status");
  });

  it("reports a server that isn't running", async () => {
    const built = buildRequestScript({ method: "GET", path: "/", body: "" }, 1);
    if (!built.ok) throw new Error(built.error);
    expect(parseRequestOutput(await run(built.script))).toEqual({ error: expect.stringMatching(/not running|ECONNREFUSED|fetch failed/i) });
  });
});

describe("parseRequestOutput", () => {
  it("turns anything else into an error", () => {
    expect(parseRequestOutput("npm WARN something")).toEqual({ error: expect.any(String) });
  });
});
