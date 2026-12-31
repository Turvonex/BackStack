"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useSidebar } from "@animate-ui/react/primitives/sidebar";
import { Button, PAGE_NAV } from "@/components/ui/Button";
import { authLinks } from "@/lib/access";
import { t, type Lang } from "@/lib/i18n";
import { Icon, itemClass, stagger } from "./parts";

const TRACK_PAGES = "/learn/track/";

/**
 * Whether `href` is the current nav item. Track lesson pages belong to "Your track" (/learn#track),
 * not to Foundations (/learn), even though they sit under /learn.
 */
export function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  if (href === "/learn#track") return pathname.startsWith(TRACK_PAGES);
  if (pathname.startsWith(TRACK_PAGES)) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Top-level nav row; the current section gets a 2px accent bar on its left edge.
 * `index` is its place in the list, for the drawer's staggered entrance. `fullLoad` renders a plain
 * <a> (a new document) for pages that need their own response headers: /playground.
 */
export function NavLink({ href, icon, index, fullLoad, children }: { href: string; icon: ReactNode; index: number; fullLoad?: boolean; children: string }) {
  const active = isActive(usePathname(), href);
  // Collapsed to the icon rail (desktop), the label is hidden, so hovering shows it as a title.
  const { state, isMobile } = useSidebar();
  const rail = state === "collapsed" && !isMobile;
  const props = {
    href,
    "aria-current": active ? ("page" as const) : undefined,
    title: rail ? children : undefined,
    // Animate UI's sidebar finds these: the hover highlight glides between them, and the fold fades their labels.
    "data-sidebar": "menu-button",
    style: stagger(index),
    className:
      `${itemClass} shell-link group-data-[collapsible=icon]/side:size-8 group-data-[collapsible=icon]/side:p-2` +
      (active
        ? ` bg-surface-2 font-semibold text-fg before:absolute before:inset-y-2 before:-left-2.5 before:w-0.5 before:rounded-full before:bg-accent group-data-[collapsible=icon]/side:before:-left-2`
        : ""),
  };
  const content = (
    <>
      {icon}
      <span className="group-data-[collapsible=icon]/side:opacity-0">{children}</span>
    </>
  );
  return fullLoad ? (
    <a {...props}>{content}</a>
  ) : (
    <Link {...props} transitionTypes={[PAGE_NAV]}>
      {content}
    </Link>
  );
}

/** Signed-out sign-up and sign-in buttons; both bring the visitor back to the page they are on. */
export function AuthButtons({ lang }: { lang: Lang }) {
  const { register, login } = authLinks(usePathname());
  return (
    <>
      <Button variant="primary" size="sm" href={register} className="my-1 h-9 group-data-[collapsible=icon]/side:size-8 group-data-[collapsible=icon]/side:px-0">
        <Icon name="plus" />
        <span className="group-data-[collapsible=icon]/side:sr-only">{t(lang, "sidebar.signUp")}</span>
      </Button>
      <Button variant="quiet" size="sm" href={login} className="h-9 group-data-[collapsible=icon]/side:size-8 group-data-[collapsible=icon]/side:px-0">
        <Icon name="signIn" />
        <span className="group-data-[collapsible=icon]/side:sr-only">{t(lang, "nav.signIn")}</span>
      </Button>
    </>
  );
}
