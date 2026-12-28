import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SiteMenubar, guideGroups, type MenubarGuide } from "./SiteMenubar";

const guides: MenubarGuide[] = [
  { slug: "sessions", title: "Sessions", group: "users", order: 2 },
  { slug: "requests", title: "Requests", group: "basics", order: 1 },
  { slug: "authentication", title: "Authentication", group: "users", order: 1 },
  { slug: "responses", title: "Responses", group: "basics", order: 2 },
];
const challenges = [
  { slug: "01-health-check", title: "Health check" },
  { slug: "02-echo-json", title: "Echo JSON" },
];

describe("guideGroups", () => {
  it("keeps the four groups in site order, guides sorted inside, and drops empty groups", () => {
    expect(guideGroups(guides)).toEqual([
      { group: "basics", guides: [guides[1], guides[3]] },
      { group: "users", guides: [guides[2], guides[0]] },
    ]);
  });
});

describe("SiteMenubar", () => {
  const html = renderToStaticMarkup(<SiteMenubar lang="en" guides={guides} challenges={challenges} />);

  it("is a menubar with Learn, Lab and Guides menus, in that order", () => {
    expect(html).toContain('role="menubar"');
    const at = (label: string) => html.indexOf(`>${label}<`);
    expect(at("Learn")).toBeGreaterThan(-1);
    expect(at("Learn")).toBeLessThan(at("Lab"));
    expect(at("Lab")).toBeLessThan(at("Guides"));
  });

  it("is hidden on phones, where the drawer menu already lists the pages", () => {
    expect(html).toMatch(/role="menubar"[^>]*class="[^"]*hidden[^"]*md:flex/);
  });

  it("names the bar for screen readers", () => {
    expect(html).toMatch(/role="menubar"[^>]*aria-label="Main"/);
  });
});
