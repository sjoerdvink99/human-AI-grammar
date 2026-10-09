import { actorKinds, type ActorKind, type Process } from "@/domain/grammar/types";
import { actorWall } from "@/domain/systems/actor-wall";

const fills: Record<ActorKind, string> = { human: "fill-human", model: "fill-model", tool: "fill-tool" };
const swatches: Record<ActorKind, string> = { human: "bg-human", model: "bg-model", tool: "bg-tool" };

export function CorpusWall({ processes }: { processes: Process[] }) {
  const { width, height, paths, counts } = actorWall(processes, { width: 1192, cell: 9, cellGap: 1, processGap: 6, rowGap: 6 });
  return (
    <figure className="reveal">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Every transformation in the corpus, colored by who performs it" className="w-full">
        {actorKinds.map((kind) => (
          <path key={kind} d={paths[kind]} className={fills[kind]} />
        ))}
      </svg>
      <figcaption className="mt-6 flex flex-wrap gap-x-8 gap-y-2 text-sm text-muted">
        {actorKinds.map((kind) => (
          <span key={kind} className="inline-flex items-center gap-2">
            <span className={`size-2.5 rounded-xs ${swatches[kind]}`} />
            <span className="font-medium text-ink tabular-nums">{counts[kind].toLocaleString("en-US")}</span> {kind} steps
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
