import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import * as SidebarRoot from "@animate-ui/react/primitives/sidebar";
import type { LessonMeta, Track, TrackLessonMeta } from "@backstack/shared";

vi.mock("next/navigation", () => ({
  usePathname: () => "/learn",
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));

// Marks what goes through next/link: in static HTML it is otherwise the same bare <a>.
vi.mock("next/link", () => ({
  default: ({ transitionTypes: _t, prefetch: _p, ...props }: Record<string, unknown>) => <a data-next-link="" {...props} />,
}));

import { Sidebar } from "./Sidebar";
import { MenuProgress, menuLinks } from "./AccountMenu";
import { isActive } from "./SidebarControls";
import type { Session } from "@/lib/access";
import type { Progress } from "@/lib/session";

const lessons: LessonMeta[] = Array.from({ length: 11 }, (_, i) => ({
  slug: `l${i}`,
  order: i,
  title: { en: `Lesson ${i}` },
  summary: "",
  estimatedMinutes: 5,
}));
const slugs = lessons.map((l) => l.slug);
const trackLessons: TrackLessonMeta[] = [1, 2, 3].map((n) => ({
  slug: `t${n}`,
  order: n,
  title: { en: `Track ${n}` },
  summary: "",
  estimatedMinutes: 30,
  section: 1,
  quiz: [],
}));

const user = { id: "u", email: "rafi@example.com", displayName: "Rafi", timezone: "UTC", language: "en", theme: "dark", onboarded: true };
const signedIn: Session = { status: "signedIn", user };

function render(session: Session, progress: Progress | null, list = lessons, community: string | null = null, track: Track | null = null) {
  return renderToStaticMarkup(
    <SidebarRoot.Provider>
      <Sidebar lang="en" session={session} progress={progress} lessons={list} track={track} trackLessons={trackLessons} community={community} />
    </SidebarRoot.Provider>,
  );
}

const ICON = "group-data-[collapsible=icon]/side:";

describe("Sidebar icon rail (Animate UI sidebar)", () => {
  it("marks each headline link as a sidebar menu button, so the gliding highlight and the fold find it", () => {
    const html = render({ status: "signedOut" }, null);
    expect(html.match(/<a[^>]*data-sidebar="menu-button"/g)).toHaveLength(7);
  });
  it("shrinks links to their icon and fades the label in the rail, keeping the label as the link's name", () => {
    const html = render({ status: "signedOut" }, null);
    expect(html).toContain(`${ICON}size-8`);
    expect(html).toMatch(new RegExp(`<span class="[^"]*${ICON.replace(/[[\]/]/g, "\\$&")}opacity-0[^"]*">Guides</span>`));
  });
  it("keeps the sign-in buttons' words for screen readers only in the rail", () => {
    const html = render({ status: "signedOut" }, null);
    expect(html).toContain(`${ICON}sr-only`);
  });
  it("gives a collapsed link a hover title, and an open one none", () => {
    const closed = renderToStaticMarkup(
      <SidebarRoot.Provider open={false}>
        <Sidebar lang="en" session={{ status: "signedOut" }} progress={null} lessons={lessons} track={null} trackLessons={trackLessons} community={null} />
      </SidebarRoot.Provider>,
    );
    expect(closed).toMatch(/<a[^>]*title="Guides"/);
    expect(render({ status: "signedOut" }, null)).not.toMatch(/<a[^>]*title="Guides"/);
  });
});

describe("Sidebar", () => {
  it("signed out offers sign-up and sign-in that come back to the current page", () => {
    const html = render({ status: "signedOut" }, null);
    expect(html).toContain("Sign up free");
    // Keeps the page the visitor is on (usePathname is mocked to /learn) as next.
    expect(html).toContain('href="/register?next=%2Flearn"');
    expect(html).toContain('href="/login?next=%2Flearn"');
    expect(html).not.toContain("Foundations ·");
  });

  it("signed in shows the account menu but no course progress in the body", () => {
    const html = render(signedIn, { completed: slugs.slice(0, 3), skipped: [], streak: 4 });
    expect(html).not.toContain("Foundations ·");
    expect(html).not.toContain("XP");
    expect(html).not.toContain("Sign up free");
    expect(html).toContain("rafi@example.com");
  });

  it("while the session is unknown, still offers sign-up and sign-in and says the account can't be reached", () => {
    const html = render({ status: "unknown" }, null);
    expect(html).toContain("Sign up free");
    expect(html).toContain('href="/login?next=%2Flearn"');
    expect(html).toContain("Can&#x27;t reach your account right now. Reload in a moment.");
    expect(html).not.toContain("rafi@example.com");
  });

  it("signed out shows no unreachable note", () => {
    expect(render({ status: "signedOut" }, null)).not.toContain("reach your account");
  });

  it("shows only the headline links, with Guides and Lab linked", () => {
    const html = render({ status: "signedOut" }, null);
    for (const label of [">Home<", ">Foundations<", ">Your track<", ">How it works<", ">Guides<", ">Lab<", ">Playground<"]) expect(html).toContain(label);
    for (const gone of ["Basic topics", ">Introduction<"]) expect(html).not.toContain(gone);
    expect(html).toContain('href="/learn"');
    expect(html).toContain('href="/#intro"');
    expect(html).toContain('href="/lab"');
    expect(html).toMatch(/<a[^>]*href="\/guides"[^>]*>[\s\S]*?Guides/);
    expect(html).not.toContain(">Soon<");
    expect(html).not.toContain('aria-disabled="true"');
    expect(html).not.toContain("Lesson 3"); // no lesson list
  });

  it("links to the playground with a plain anchor after Lab, so the page loads fully", () => {
    const html = render({ status: "signedOut" }, null);
    const tag = (href: string) => html.match(new RegExp(`<a[^>]*href="${href}"[^>]*>`))?.[0] ?? "";
    expect(tag("/lab")).toContain("data-next-link"); // control: the mock marks Next links
    expect(tag("/playground")).toContain('data-sidebar="menu-button"');
    expect(tag("/playground")).not.toContain("data-next-link");
    expect(html.indexOf('href="/playground"')).toBeGreaterThan(html.indexOf('href="/lab"'));
  });

  it("links to the track section of /learn", () => {
    const html = render({ status: "signedOut" }, null);
    expect(html).toMatch(/<a[^>]*href="\/learn#track"[^>]*>[\s\S]*?Your track/);
  });

  it("marks the current section", () => {
    const html = render({ status: "signedOut" }, null);
    expect(html).toMatch(/<a[^>]*href="\/learn"[^>]*aria-current="page"|<a[^>]*aria-current="page"[^>]*href="\/learn"/);
  });

  it("has no language switch (the site is English only)", () => {
    for (const session of [{ status: "signedOut" }, { status: "unknown" }, signedIn] as Session[]) {
      const html = render(session, { completed: [], skipped: [], streak: 0 });
      expect(html).not.toContain(">EN<");
      expect(html).not.toMatch(/[ঀ-৿]/);
    }
  });

  it("uses no emoji", () => {
    const html = render(signedIn, { completed: [], skipped: [], streak: 0 });
    expect(html).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe("AccountMenu progress", () => {
  it("MenuProgress shows the course line, bar and streak", () => {
    const html = renderToStaticMarkup(<MenuProgress lang="en" progress={{ completed: slugs.slice(0, 3), skipped: [], streak: 4 }} lessons={lessons} trackLine={null} />);
    expect(html).toContain("Foundations · 2 of 10");
    expect(html).toContain("4-day streak");
    expect(html).not.toContain("XP");
  });

  it("MenuProgress adds the track line and bar when a track is chosen", () => {
    const html = renderToStaticMarkup(
      <MenuProgress lang="en" progress={{ completed: [...slugs.slice(0, 3), "track-t1"], skipped: [], streak: 1 }} lessons={lessons.slice(0, 3)} trackLine={{ track: "python", done: 1, total: 3 }} />,
    );
    expect(html).toContain("Foundations · 2 of 2");
    expect(html).toContain("Python track · 1 of 3");
  });

  it("MenuProgress has no track line without a track, and Foundations ignores track slugs", () => {
    const html = renderToStaticMarkup(
      <MenuProgress lang="en" progress={{ completed: ["l0", "track-t1"], skipped: [], streak: 1 }} lessons={lessons} trackLine={null} />,
    );
    expect(html).not.toContain("track ·");
    expect(html).toContain("Foundations · 0 of 10");
  });

  it("MenuProgress leaves the welcome out of the Foundations count, like the lesson pages", () => {
    const html = renderToStaticMarkup(<MenuProgress lang="en" progress={{ completed: ["l0"], skipped: [], streak: 1 }} lessons={lessons.slice(0, 1)} trackLine={null} />);
    expect(html).not.toContain("Foundations ·");
  });

  it("MenuProgress renders nothing without progress", () => {
    expect(renderToStaticMarkup(<MenuProgress lang="en" progress={null} lessons={lessons} trackLine={null} />)).toBe("");
  });

  it("MenuProgress shows only the streak when there are no lessons", () => {
    const html = renderToStaticMarkup(<MenuProgress lang="en" progress={{ completed: [], skipped: [], streak: 2 }} lessons={[]} trackLine={null} />);
    expect(html).toContain("2-day streak");
    expect(html).not.toContain("Foundations ·");
  });

  it("menuLinks lists Continue first, then Profile, Change password, Redo the interview", () => {
    expect(menuLinks({ href: "/learn/l3", title: "Lesson 3" }).map((l) => l.href)).toEqual(["/learn/l3", "/profile", "/profile#password", "/welcome?redo=1"]);
  });

  it("menuLinks drops Continue when there is no next lesson", () => {
    expect(menuLinks(null).map((l) => l.href)).toEqual(["/profile", "/profile#password", "/welcome?redo=1"]);
  });
});

describe("account menu data", () => {
  it("never carries track quiz data to the client menu", () => {
    const quizLessons = trackLessons.map((l) => ({ ...l, quiz: [{ q: "SECRETQ", options: ["a", "b"], answer: 1, why: "SECRETWHY" }] }));
    const html = renderToStaticMarkup(
      <SidebarRoot.Provider>
        <Sidebar lang="en" session={signedIn} progress={{ completed: slugs.concat("track-t1"), skipped: [], streak: 1 }} lessons={lessons} track="node" trackLessons={quizLessons} community={null} />
      </SidebarRoot.Provider>,
    );
    expect(html).not.toMatch(/SECRET|quiz|answer/);
  });
});

describe("Sidebar community link", () => {
  it("is absent when no link is set", () => {
    expect(render({ status: "signedOut" }, null)).not.toMatch(/community|discord/i);
  });
  it("is an external, safe anchor when set", () => {
    const html = render({ status: "signedOut" }, null, lessons, "https://discord.gg/abc");
    expect(html).toContain('href="https://discord.gg/abc"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("Join the community");
  });
});

describe("isActive", () => {
  it("makes Your track, not Foundations, the current item on a track lesson", () => {
    expect(isActive("/learn/track/04-your-first-server", "/learn#track")).toBe(true);
    expect(isActive("/learn/track/04-your-first-server", "/learn")).toBe(false);
  });
  it("keeps Foundations current on /learn and its lessons", () => {
    expect(isActive("/learn", "/learn")).toBe(true);
    expect(isActive("/learn/01-what-is-a-server", "/learn")).toBe(true);
    expect(isActive("/learn", "/learn#track")).toBe(false);
    expect(isActive("/learn/01-what-is-a-server", "/learn#track")).toBe(false);
  });
  it("matches home only on /", () => {
    expect(isActive("/", "/")).toBe(true);
    expect(isActive("/learn", "/")).toBe(false);
  });
});
