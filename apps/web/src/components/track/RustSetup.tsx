import Link from "next/link";
import { t, type Lang } from "@/lib/i18n";
import { CodeBlock } from "@/components/lesson/CodeBlock";
import { PAGE_NAV } from "@/components/ui/Button";

/** The Rust setup on the first lessons, which teach basics a Rust learner already knows and show Node.js code. */
export function RustSetup({ lang }: { lang: Lang }) {
  return (
    <section className="mb-6 rounded-xl border border-border-strong p-5">
      <h2 className="text-sm font-semibold">{t(lang, "rustSetup.title")}</h2>
      <p className="mt-1.5 text-sm text-muted">{t(lang, "rustSetup.note")}</p>
      <p className="mt-1.5 text-sm text-muted">{t(lang, "rustSetup.nodeShown")}</p>
      <p className="mt-1.5 text-sm">
        <Link href="/learn?mode=skip&list=track" transitionTypes={[PAGE_NAV]} className="ring-focus font-medium text-fg underline underline-offset-4">
          {t(lang, "learn.skipLink")}
        </Link>
      </p>
      <p className="mt-3 text-sm text-muted">{t(lang, "rustSetup.install")}</p>
      <p className="mt-3 text-sm text-muted">{t(lang, "rustSetup.create")}</p>
      {/* `lesson` gives the code block its styles; kept to the block so it doesn't restyle the box. */}
      <div className="lesson">
        <CodeBlock>
          <code className="language-bash">{"cargo new notes-api\ncd notes-api\ncargo run"}</code>
        </CodeBlock>
      </div>
      <p className="text-sm text-muted">{t(lang, "rustSetup.expected")}</p>
    </section>
  );
}
