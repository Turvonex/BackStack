import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToReadableStream } from "react-dom/server";
import type { Track } from "@backstack/shared";
import enMessages from "@/messages/en.json";

const learner = vi.hoisted(() => ({ track: null as Track | null }));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => {} }),
  usePathname: () => "/learn",
  redirect: () => { throw new Error("redirect"); },
  notFound: () => { throw new Error("notFound"); },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/prefsServer", () => ({ getPrefs: async () => ({ lang: "en" }) }));
vi.mock("@/lib/session", () => ({
  getSession: async () => ({ status: "signedIn", user: { id: "u1", onboarded: true } }),
  getTrack: async () => learner.track,
  getProgress: async () => null,
}));

import TrackLessonPage from "@/app/(site)/learn/track/[slug]/page";

// The streaming renderer, because the lesson body (MDXRemote) is an async server component: it runs for real here.
async function render(slug: string): Promise<string> {
  const stream = await renderToReadableStream(await TrackLessonPage({ params: Promise.resolve({ slug }) }));
  await stream.allReady;
  return new Response(stream).text();
}

describe("track lesson page: Rust setup box", () => {
  beforeEach(() => {
    learner.track = "rust";
  });

  it("shows the box above the body on a lesson before Rust starts", async () => {
    const html = await render("01-your-tools");
    expect(html).toContain(enMessages["rustSetup.title"]);
    expect(html).toContain(enMessages["rustSetup.note"]);
    expect(html).toContain("cargo new notes-api");
    expect(html).toContain("cargo run");
    expect(html).toContain("Hello, world!");
    expect(html).toContain('href="/learn?mode=skip&amp;list=track"');
    expect(html.indexOf(enMessages["rustSetup.title"])).toBeLessThan(html.indexOf("Goal:"));
  });
  it("shows it on lesson 03 too, and not from lesson 04", async () => {
    expect(await render("03-working-with-data")).toContain(enMessages["rustSetup.title"]);
    expect(await render("04-your-first-server")).not.toContain(enMessages["rustSetup.title"]);
  });
  it("shows the Node.js code of lessons 01-03, so no step is empty, and says so", async () => {
    for (const [slug, code] of [["01-your-tools", "node --version"], ["02-language-essentials", "// variables.ts"], ["03-working-with-data", "// json-basics.ts"]]) {
      const html = await render(slug);
      expect(html, slug).toContain(code);
      expect(html, slug).toContain(enMessages["rustSetup.nodeShown"]);
    }
  });
  it("does not show Node.js code from lesson 04", async () => {
    learner.track = "node";
    const node = await render("04-your-first-server");
    learner.track = "rust";
    const rust = await render("04-your-first-server");
    expect(node).toContain("npm install express");
    expect(rust).not.toContain("npm install express");
  });
  it("is not shown on the other tracks", async () => {
    for (const track of ["node", "python", "go"] as const) {
      learner.track = track;
      expect(await render("01-your-tools")).not.toContain(enMessages["rustSetup.title"]);
    }
  });
});
