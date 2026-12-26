import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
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
// MDXRemote is an async server component, which a static render cannot run; the body is not under test.
vi.mock("next-mdx-remote/rsc", () => ({ MDXRemote: () => <p>lesson body</p> }));
vi.mock("@/lib/prefsServer", () => ({ getPrefs: async () => ({ lang: "en" }) }));
vi.mock("@/lib/session", () => ({
  getSession: async () => ({ status: "signedIn", user: { id: "u1", onboarded: true } }),
  getTrack: async () => learner.track,
  getProgress: async () => null,
}));

import TrackLessonPage from "@/app/(site)/learn/track/[slug]/page";

const render = async (slug: string) => renderToStaticMarkup(await TrackLessonPage({ params: Promise.resolve({ slug }) }));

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
    expect(html.indexOf(enMessages["rustSetup.title"])).toBeLessThan(html.indexOf("lesson body"));
  });
  it("shows it on lesson 03 too, and not from lesson 04", async () => {
    expect(await render("03-working-with-data")).toContain(enMessages["rustSetup.title"]);
    expect(await render("04-your-first-server")).not.toContain(enMessages["rustSetup.title"]);
  });
  it("is not shown on the other tracks", async () => {
    for (const track of ["node", "python", "go"] as const) {
      learner.track = track;
      expect(await render("01-your-tools")).not.toContain(enMessages["rustSetup.title"]);
    }
  });
});
