import type { CitationContext } from "../../../shared/types";

export function ContextCard({
  ctx,
  selected,
  onToggle,
  onRemove,
}: {
  ctx: CitationContext;
  selected?: boolean;
  onToggle?: () => void;
  onRemove?: () => void;
}) {
  return (
    <div
      className={`ctx ${selected ? "on" : ""}`}
      draggable={!!onToggle}
      onDragStart={(e) => e.dataTransfer.setData("text/x-context", ctx.id)}
    >
      {onToggle && <input type="checkbox" checked={!!selected} onChange={onToggle} title="Select for outline" />}
      <div>
        <div className="sentence">{ctx.sentence}</div>
        <div className="ctx-meta">
          in <i>{ctx.citingPaper.title}</i>
          {ctx.citingPaper.year ? ` (${ctx.citingPaper.year})` : ""} · {ctx.section}
          {ctx.relevance !== undefined && <span className="rel" style={{ width: `${Math.max(4, ctx.relevance * 60)}px` }} title={`relevance ${ctx.relevance.toFixed(2)}`} />}
        </div>
        <div className="cited">cites: {ctx.cited.map((c) => `${c.title}${c.year ? ` (${c.year})` : ""}`).join("; ")}</div>
      </div>
      {onRemove && (
        <button className="icon" title="Detach from outline item" onClick={onRemove}>
          ✕
        </button>
      )}
    </div>
  );
}
