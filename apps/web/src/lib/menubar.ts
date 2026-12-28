import { challenges } from "@backstack/challenges";
import { listGuidesOrEmpty } from "@/lib/guides";
import type { MenubarChallenge, MenubarGuide } from "@/components/shell/SiteMenubar";

/** What the site menu bar lists, worked out on the server: titles and slugs only, so no guide
 *  body or challenge starter code reaches the browser. */
export async function menubarData(): Promise<{ guides: MenubarGuide[]; challenges: MenubarChallenge[] }> {
  const guides = await listGuidesOrEmpty();
  return {
    guides: guides.map((g) => ({ slug: g.slug, title: g.title.en, group: g.group, order: g.order })),
    challenges: challenges.map((c) => ({ slug: c.slug, title: c.title })),
  };
}
