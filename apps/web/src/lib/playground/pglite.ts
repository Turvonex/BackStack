import type { PGlite } from "@electric-sql/pglite";

let loading: Promise<() => Promise<PGlite>> | null = null;

async function download(url: URL): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not download Postgres (${res.status})`);
  return res;
}

/**
 * Downloads Postgres on demand (never at page load) and returns a factory for fresh, empty
 * databases that reuses the downloaded files. Memoised.
 */
export function loadPglite(): Promise<() => Promise<PGlite>> {
  // The bundler serves a file for each `new URL(…, import.meta.url)`, so the paths must stay literal.
  loading ??= (async () => {
    const [{ PGlite }, pgliteWasmModule, initdbWasmModule, fsBundle] = await Promise.all([
      import("@electric-sql/pglite"),
      WebAssembly.compileStreaming(download(new URL("@electric-sql/pglite/pglite.wasm", import.meta.url))),
      WebAssembly.compileStreaming(download(new URL("@electric-sql/pglite/initdb.wasm", import.meta.url))),
      download(new URL("@electric-sql/pglite/pglite.data", import.meta.url)).then((res) => res.blob()),
    ]);
    return () => PGlite.create({ pgliteWasmModule, initdbWasmModule, fsBundle });
  })().catch((e) => {
    loading = null;
    throw e;
  });
  return loading;
}
