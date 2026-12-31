"use client";
import { CodeBlock } from "@/components/lesson/CodeBlock";
import { t, type Lang } from "@/lib/i18n";
import { trackHref } from "@/lib/trackCourse";

/** Go install is in this lesson, and Rust learners get their setup box at the top of it. */
const SETUP_LESSON = trackHref("01-your-tools");

const DOCKER = 'docker run --rm -it -v "$PWD":/app -w /app';

const LANGUAGES = [
  { name: "playground.local.go", setup: "playground.local.setupGo", commands: "go mod init notes\ngo run .", docker: `${DOCKER} golang:1.26 go run .` },
  { name: "playground.local.rust", setup: "playground.local.setupRust", commands: "cargo new notes\ncd notes\ncargo run", docker: `${DOCKER} rust:1 cargo run` },
];

function Commands({ text }: { text: string }) {
  return (
    // `lesson` gives the code block its styles.
    <div className="lesson min-w-0">
      <CodeBlock>
        <code className="language-bash">{text}</code>
      </CodeBlock>
    </div>
  );
}

/** Go and Rust don't run in the browser: the commands to run them on your own computer. */
export function LocalTab({ lang }: { lang: Lang }) {
  return (
    <div className="min-w-0">
      <p className="text-sm text-muted">{t(lang, "playground.local.intro")}</p>
      {LANGUAGES.map((l) => (
        <section key={l.name} className="mt-6">
          <h2 className="text-lg font-semibold">{t(lang, l.name)}</h2>
          <Commands text={l.commands} />
          <h3 className="text-sm font-medium text-muted">{t(lang, "playground.local.docker")}</h3>
          <Commands text={l.docker} />
          {/* A plain link: a full load leaves this page's isolation headers behind. */}
          <a href={SETUP_LESSON} className="ring-focus text-sm font-medium underline underline-offset-4">
            {t(lang, l.setup)}
          </a>
        </section>
      ))}
    </div>
  );
}
