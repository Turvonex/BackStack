// Imported by next.config.ts, so it uses no "@/" paths.

export type Header = { key: string; value: string };

/**
 * The Node tab runs in StackBlitz WebContainers, which need a cross-origin isolated page.
 * require-corp rather than credentialless: Safari supports only require-corp.
 */
export const PLAYGROUND_HEADERS: Header[] = [
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
];

/** What next.config's headers() returns: the security headers everywhere, isolation on /playground only. */
export function headersConfig(security: Header[], playground: Header[]): { source: string; headers: Header[] }[] {
  return [
    { source: "/:path*", headers: security },
    { source: "/playground", headers: playground },
  ];
}
