import { Citation } from "@/components/ui/citation";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const resources = [
  { label: "Paper", href: "" },
  { label: "GitHub", href: "https://github.com/sjoerdvink99/human-AI-grammar" },
  { label: "Video", href: "" },
];

const people = [
  { label: "Sjoerd Vink", href: "https://sjoerdvink99.github.io/" },
  {
    label: "Alexandra Scott",
    href: "https://scholar.google.com/citations?user=v0v7q6QAAAAJ&hl=en",
  },
  {
    label: "Manling Yang",
    href: "https://scholar.google.com/citations?user=1wQouukAAAAJ&hl=en&oi=ao",
  },
  {
    label: "Byungmoo Kim",
    href: "https://scholar.google.com/citations?user=b8hP6GUAAAAJ&hl=en",
  },
  {
    label: "Michael Behrisch",
    href: "https://scholar.google.com/citations?user=12Bl2VgAAAAJ&hl=en",
  },
  { label: "Remco Chang", href: "https://www.cs.tufts.edu/~remco/" },
];

const abstract =
  "Advances in AI have expanded the capabilities of interactive systems and the complexity of the processes through which humans and AI interact. How these processes are organized shapes what users can influence, when they can intervene, and how their actions affect subsequent computation. Yet these structures remain difficult to describe and compare systematically, limiting designers’ ability to reason about alternative interaction designs. We introduce a grammar for expressing human-AI processes as transformations between representations. We apply the grammar to a corpus of 137 systems to describe and compare their processes and explore alternative interaction designs. Finally, we examine system reconstruction from grammar expressions and investigate how experts specify systems using natural-language prompts or a visual notation of the grammar.";

const plainCitation =
  "Sjoerd Vink, Alexandra Scott, Manling Yang, Byungmoo Kim, Michael Behrisch, and Remco Chang. 2026. A Grammar for Human-AI Systems.";

const bibtex = `@misc{vink2026grammar,
  title  = {A Grammar for Human-AI Systems},
  author = {Vink, Sjoerd and Scott, Alexandra and Yang, Manling and
            Kim, Byungmoo and Behrisch, Michael and Chang, Remco},
  year   = {2026}
}`;

const Heading = ({ children }: { children: React.ReactNode }) => (
  <h2 className="mb-3 text-xs font-semibold tracking-wide text-muted uppercase">
    {children}
  </h2>
);

const LinkList = ({ links }: { links: { label: string; href: string }[] }) => (
  <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
    {links.map(({ label, href }) => (
      <li key={label}>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="font-medium underline decoration-line-strong underline-offset-4 transition-colors hover:text-accent hover:decoration-current"
          >
            {label}
          </a>
        ) : (
          <span className="text-faint" title="Coming soon">
            {label}
          </span>
        )}
      </li>
    ))}
  </ul>
);

export default function HomePage() {
  return (
    <div className="mx-auto w-full max-w-3xl pt-8 sm:pt-12">
      <header className="text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
          A Grammar for Human-AI Systems
        </h1>
        <p className="mt-3 text-[15px] text-balance">
          Sjoerd Vink, Alexandra Scott, Manling Yang, Byungmoo Kim, Michael Behrisch, Remco Chang
        </p>
        <p className="mx-auto mt-5 max-w-xl text-[15px] leading-relaxed text-pretty text-muted">
          A repository for describing, comparing, and exploring Human-AI systems
          through a common process representation.
        </p>
      </header>

      <figure className="mt-12">
        {/* eslint-disable-next-line @next/next/no-img-element -- static export, no image optimizer */}
        <img
          src={`${basePath}/teaser.png`}
          alt="A human-AI system's interface (left) is described in the grammar as a chain of states and transformations (center), which supports describing systems, comparing differences, and specifying new systems (right)."
          width={2400}
          height={1161}
          className="h-auto w-full"
        />
      </figure>

      <div className="mt-12 space-y-10 border-t border-line pt-10">
        <section>
          <Heading>Abstract</Heading>
          <p className="text-[15px] leading-relaxed text-pretty">{abstract}</p>
        </section>

        <section>
          <Heading>Resources</Heading>
          <LinkList links={resources} />
        </section>

        <section>
          <Heading>Reference</Heading>
          <div className="space-y-3">
            <Citation text={plainCitation} format="Plain text" />
            <Citation text={bibtex} format="BibTeX" mono />
          </div>
        </section>

        <section>
          <Heading>People</Heading>
          <LinkList links={people} />
        </section>
      </div>
    </div>
  );
}
