import type { Transform } from "@/domain/grammar/types";
import { actorKinds } from "@/domain/grammar/types";
import { cx } from "@/lib/cx";
import { actorInitial, actorPalette } from "./markers";

function ActorSquare({ actor, className }: { actor: Transform["actor"]; className?: string }) {
  return (
    <span
      className={cx("inline-flex size-3.5 shrink-0 items-center justify-center rounded-[3px] font-mono text-[9px] leading-none font-semibold text-white", className)}
      style={{ background: actorPalette[actor] }}
    >
      {actorInitial(actor)}
    </span>
  );
}

export function ActorStrip({ transforms, highlight }: { transforms: Transform[]; highlight?: ReadonlySet<number> }) {
  return (
    <span className="inline-flex gap-0.5 align-middle">
      {transforms.map((transform, index) => (
        <span key={index} title={`${transform.actor} ${transform.operation}`} className="inline-flex">
          <ActorSquare actor={transform.actor} className={cx(highlight && !highlight.has(index) && "opacity-20")} />
        </span>
      ))}
    </span>
  );
}

export function ActorLegend() {
  return (
    <span className="inline-flex items-center gap-3 text-faint">
      {actorKinds.map((actor) => (
        <span key={actor} className="inline-flex items-center gap-1.5">
          <ActorSquare actor={actor} />
          {actor}
        </span>
      ))}
    </span>
  );
}

export function Step({ actor, operation }: { actor: Transform["actor"]; operation: string }) {
  return (
    <span className="font-mono text-[12px] whitespace-nowrap" style={{ color: actorPalette[actor] }}>
      {actor} {operation}
    </span>
  );
}
