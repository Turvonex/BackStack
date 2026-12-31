"use client";
import Link from "next/link";
import { GUIDE_GROUPS, type GuideGroup } from "@backstack/shared";
import { Menubar } from "@animate-ui/react/primitives/radix-ui/menubar";
import { PAGE_NAV } from "@/components/ui/Button";
import { Icon } from "@/components/sidebar/parts";
import { guideHref } from "@/lib/guideLinks";
import { t, type Lang } from "@/lib/i18n";

/** Only what the menu shows of a guide: never its body. */
export interface MenubarGuide {
  slug: string;
  title: string;
  group: GuideGroup;
  order: number;
}

export interface MenubarChallenge {
  slug: string;
  title: string;
}

/** The guides by group, in the site's group order, sorted inside; empty groups dropped. */
export function guideGroups(guides: MenubarGuide[]): { group: GuideGroup; guides: MenubarGuide[] }[] {
  return GUIDE_GROUPS.map((group) => ({
    group,
    guides: guides.filter((g) => g.group === group).sort((a, b) => a.order - b.order),
  })).filter((g) => g.guides.length > 0);
}

const trigger =
  "ring-focus flex h-8 cursor-default items-center rounded-[7px] px-2.5 text-[13px] text-muted outline-none select-none " +
  "transition-colors duration-(--dur-fast) hover:bg-surface-2 hover:text-fg data-[state=open]:bg-surface-2 data-[state=open]:text-fg";
const content =
  "z-50 min-w-[220px] origin-(--radix-menubar-content-transform-origin) rounded-xl border border-border bg-bg p-1.5 shadow-md outline-none";
const item =
  "flex w-full cursor-default items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] text-muted outline-none select-none " +
  "transition-colors duration-(--dur-fast) data-highlighted:bg-surface-2 data-highlighted:text-fg data-[state=open]:bg-surface-2 data-[state=open]:text-fg";
const separator = "-mx-1.5 my-1 h-px bg-border";

function LinkItem({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Menubar.Item asChild className={item}>
      <Link href={href} transitionTypes={[PAGE_NAV]}>
        {children}
      </Link>
    </Menubar.Item>
  );
}

/**
 * The site's menu bar (Animate UI's Radix menubar): Learn, Lab and Guides open as menus, and
 * moving between triggers while one is open glides the open menu across. Arrow keys move
 * between menus and items, Escape closes. Desktop only: on phones the drawer lists the pages.
 */
export function SiteMenubar({
  lang,
  guides,
  challenges,
  className = "",
}: {
  lang: Lang;
  guides: MenubarGuide[];
  challenges: MenubarChallenge[];
  className?: string;
}) {
  return (
    <Menubar.Root aria-label={t(lang, "nav.main")} className={`hidden items-center gap-0.5 md:flex ${className}`}>
      <Menubar.Menu>
        <Menubar.Trigger className={trigger}>{t(lang, "nav.learn")}</Menubar.Trigger>
        <Menubar.Portal>
          <Menubar.Content align="start" sideOffset={8} className={content}>
            <LinkItem href="/learn">
              <Icon name="learn" />
              {t(lang, "nav.learn")}
            </LinkItem>
            <Menubar.Separator className={separator} />
            <LinkItem href="/learn#foundations">{t(lang, "nav.basics")}</LinkItem>
            <LinkItem href="/learn#track">{t(lang, "nav.track")}</LinkItem>
            <LinkItem href="/learn?mode=skip&list=track">{t(lang, "learn.skipLink")}</LinkItem>
          </Menubar.Content>
        </Menubar.Portal>
      </Menubar.Menu>

      <Menubar.Menu>
        <Menubar.Trigger className={trigger}>{t(lang, "nav.lab")}</Menubar.Trigger>
        <Menubar.Portal>
          <Menubar.Content align="start" sideOffset={8} className={content}>
            <LinkItem href="/lab">
              <Icon name="lab" />
              {t(lang, "lab.challengesTitle")}
            </LinkItem>
            {/* A plain <a>, not LinkItem: the playground needs a full load to get its headers. */}
            <Menubar.Item asChild className={item}>
              <a href="/playground">
                <Icon name="playground" />
                {t(lang, "nav.playground")}
              </a>
            </Menubar.Item>
            {challenges.length > 0 ? <Menubar.Separator className={separator} /> : null}
            {challenges.map((c) => (
              <LinkItem key={c.slug} href={`/lab/${c.slug}`}>
                <span className="w-5 font-mono text-xs tabular-nums text-subtle">{c.slug.slice(0, 2)}</span>
                <span className="truncate">{c.title}</span>
              </LinkItem>
            ))}
          </Menubar.Content>
        </Menubar.Portal>
      </Menubar.Menu>

      <Menubar.Menu>
        <Menubar.Trigger className={trigger}>{t(lang, "nav.guides")}</Menubar.Trigger>
        <Menubar.Portal>
          <Menubar.Content align="start" sideOffset={8} className={content}>
            <LinkItem href="/guides">
              <Icon name="guides" />
              {t(lang, "guides.title")}
            </LinkItem>
            {guides.length > 0 ? <Menubar.Separator className={separator} /> : null}
            {guideGroups(guides).map(({ group, guides: list }) => (
              <Menubar.Sub key={group}>
                <Menubar.SubTrigger className={item}>
                  {t(lang, `guides.group.${group}`)}
                  <Icon name="arrow" className="ml-auto size-3.5" />
                </Menubar.SubTrigger>
                <Menubar.Portal>
                  <Menubar.SubContent sideOffset={6} className={content}>
                    {list.map((g) => (
                      <LinkItem key={g.slug} href={guideHref(g.slug)}>
                        {g.title}
                      </LinkItem>
                    ))}
                  </Menubar.SubContent>
                </Menubar.Portal>
              </Menubar.Sub>
            ))}
          </Menubar.Content>
        </Menubar.Portal>
      </Menubar.Menu>
    </Menubar.Root>
  );
}
