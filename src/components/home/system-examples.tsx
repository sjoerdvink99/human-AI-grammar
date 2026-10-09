import Image from "next/image";
import Link from "next/link";
import { GraphView } from "@/components/grammar/graph-view";
import { processGraph } from "@/domain/grammar/graph";
import type { SystemEntry } from "@/domain/systems/types";
import { shortAuthors } from "@/lib/format";
import { screenshotFor } from "@/lib/screenshots";

const picks = [
  { citationKey: "shen2024neural", process: "Inpaint an image" },
  { citationKey: "peng2025fusain", process: "Reuse and re-edit generated image" },
  { citationKey: "tao2025aifiligree", process: "T2I Divergence" },
];

function findExample(entries: SystemEntry[], { citationKey, process: name }: (typeof picks)[number]) {
  const entry = entries.find(({ paper }) => paper.citationKey === citationKey);
  const process = entry?.processes.find((candidate) => candidate.name === name);
  const [screenshot] = screenshotFor(citationKey);
  if (!entry || !process?.result.ok || !screenshot) throw new Error(`Missing home page example: ${citationKey}, ${name}`);
  return { entry, description: process.description, graph: processGraph(process.result.process), screenshot };
}

export function SystemExamples({ entries, pageIds }: { entries: SystemEntry[]; pageIds: Map<string, number> }) {
  return (
    <ul className="space-y-20 sm:space-y-28">
      {picks.map((pick) => {
        const { entry, description, graph, screenshot } = findExample(entries, pick);
        const pageId = pageIds.get(pick.citationKey);
        return (
          <li key={pick.citationKey} className="reveal">
            <div className="grid items-center gap-x-16 gap-y-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
              <div className="relative aspect-[21/10] overflow-hidden rounded-2xl border border-line">
                <Image src={screenshot} alt={`Interface of ${entry.name}`} fill unoptimized className="scale-[1.07] object-cover object-top" />
              </div>
              <div>
                <h3 className="text-xl font-semibold tracking-tight">
                  {pageId === undefined ? (
                    entry.name
                  ) : (
                    <Link href={`/systems/${pageId}`} className="transition-colors hover:text-accent">
                      {entry.name}
                    </Link>
                  )}
                </h3>
                <p className="mt-1 text-sm text-muted">
                  {shortAuthors(entry.paper.authors)}, {entry.paper.venue} {entry.paper.year}
                </p>
                <p className="mt-4 text-[15px] leading-relaxed text-pretty">{description}</p>
              </div>
            </div>
            <div className="mt-10">
              <GraphView graph={graph} fit />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
