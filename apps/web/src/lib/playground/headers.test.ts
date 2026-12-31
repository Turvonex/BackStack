import { describe, expect, it } from "vitest";
import { headersConfig, PLAYGROUND_HEADERS } from "./headers";

describe("playground headers", () => {
  const security = [{ key: "X-Frame-Options", value: "DENY" }];
  const config = headersConfig(security, PLAYGROUND_HEADERS);

  it("keeps the security headers on every page", () => {
    expect(config).toContainEqual({ source: "/:path*", headers: security });
  });

  it("makes only /playground cross-origin isolated", () => {
    const playground = config.filter((c) => c.headers.some((h) => h.key.startsWith("Cross-Origin")));
    expect(playground).toEqual([{ source: "/playground", headers: PLAYGROUND_HEADERS }]);
    expect(PLAYGROUND_HEADERS).toEqual([
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
    ]);
  });
});
