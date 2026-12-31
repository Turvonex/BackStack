import type { Metadata } from "next";
import { getPrefs } from "@/lib/prefsServer";
import { lessonMetadata } from "@/lib/site";
import { t } from "@/lib/i18n";
import { Playground } from "@/components/playground/Playground";

export const metadata: Metadata = lessonMetadata({ title: { en: t("en", "playground.title") }, summary: t("en", "playground.summary") }, "/playground");

/** Public: nothing here needs an account, and nothing is sent to the API. */
export default async function PlaygroundPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const [{ lang }, { tab }] = await Promise.all([getPrefs(), searchParams]);
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">{t(lang, "playground.title")}</h1>
      <p className="mt-2 mb-6 text-muted">{t(lang, "playground.summary")}</p>
      <Playground lang={lang} initialTab={tab === "node" || tab === "local" ? tab : "sql"} />
    </>
  );
}
