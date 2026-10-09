import Link from "next/link";
import { ControlComparison } from "@/components/home/control-comparison";
import { CorpusWall } from "@/components/home/corpus-wall";
import { Feature } from "@/components/home/feature";
import { StoryScroll } from "@/components/home/story-scroll";
import { SystemExamples } from "@/components/home/system-examples";
import { Citation } from "@/components/ui/citation";
import { listSystems } from "@/db/queries";
import { loadPublishedEntries } from "@/lib/published-corpus";

const resources = [
  { label: "Paper", href: "" },
  { label: "GitHub", href: "https://github.com/sjoerdvink99/human-AI-grammar" },
  { label: "Video", href: "" },
];

const authors = [
  { name: "Sjoerd Vink", href: "https://sjoerdvink99.github.io/" },
  {
    name: "Alexandra Scott",
    href: "https://scholar.google.com/citations?user=v0v7q6QAAAAJ&hl=en",
  },
  {
    name: "Manling Yang",
    href: "https://scholar.google.com/citations?user=1wQouukAAAAJ&hl=en&oi=ao",
  },
  {
    name: "Byungmoo Kim",
    href: "https://scholar.google.com/citations?user=b8hP6GUAAAAJ&hl=en",
  },
  {
    name: "Michael Behrisch",
    href: "https://scholar.google.com/citations?user=12Bl2VgAAAAJ&hl=en",
  },
  { name: "Remco Chang", href: "https://www.cs.tufts.edu/~remco/" },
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

const linkStyle = "underline decoration-line-strong underline-offset-4 transition-colors hover:text-accent hover:decoration-current";

const actionStyle = "inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium transition-colors";

export default function HomePage() {
  const entries = loadPublishedEntries();
  const pageIds = new Map(listSystems().map(({ id, paper }) => [paper.citationKey, id]));
  const processes = entries.flatMap((entry) => entry.processes.flatMap(({ result }) => (result.ok ? [result.process] : [])));
  return (
    <>
      <StoryScroll>
        <h1 className="text-4xl leading-[1.08] font-semibold tracking-tight text-balance sm:[@media(min-height:50rem)]:text-5xl">A Grammar for Human-AI Systems</h1>
        <p className="mt-5 text-[15px] leading-relaxed">
          {authors.map(({ name, href }, index) => (
            <span key={name}>
              {index > 0 && ", "}
              <a href={href} target="_blank" rel="noreferrer" className="transition-colors hover:text-accent">
                {name}
              </a>
            </span>
          ))}
        </p>
        <p className="mt-5 text-[15px] leading-relaxed text-pretty text-muted">{abstract}</p>
        <div className="mt-7 flex flex-wrap gap-2">
          <Link href="/systems" className={`${actionStyle} bg-ink text-white hover:bg-black`}>
            Explore the systems
          </Link>
          <Link href="/grammar" className={`${actionStyle} text-ink hover:bg-wash`}>
            Read the grammar
          </Link>
        </div>
      </StoryScroll>

      <Feature
        title="Same goal, different control"
        text="Three designs turn a brief into a poster. Their interfaces could look alike, but the grammar shows where a person can step in and what happens after that."
      >
        <ControlComparison />
      </Feature>

      <Feature
        title="From published systems to one notation"
        text="Each system in the corpus is described from its paper. The same few elements express a 3D canvas, a pen-based image composer, and a jewelry design tool."
      >
        <SystemExamples entries={entries} pageIds={pageIds} />
      </Feature>

      <Feature
        title={`${entries.length} systems in one picture`}
        text="Each square is a transformation, and each strip of squares is a process. Processes with the largest share of human steps come first."
      >
        <CorpusWall processes={processes} />
      </Feature>

      <section className="mt-28 grid gap-x-20 gap-y-8 border-t border-line pt-16 sm:mt-40 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Cite this work</h2>
          <ul className="mt-5 space-y-2 text-[15px]">
            {resources.map(({ label, href }) => (
              <li key={label}>
                {href ? (
                  <a href={href} target="_blank" rel="noreferrer" className={linkStyle}>
                    {label}
                  </a>
                ) : (
                  <span className="text-muted">{label} coming soon</span>
                )}
              </li>
            ))}
          </ul>
        </div>
        <div className="min-w-0 space-y-3">
          <Citation text={plainCitation} format="Plain text" />
          <Citation text={bibtex} format="BibTeX" mono />
        </div>
      </section>
    </>
  );
}
