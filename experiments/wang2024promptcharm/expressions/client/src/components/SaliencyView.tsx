// tool_1 translate: prompt tokens shaded by token_saliency (saliency_view).
// Hover → hovered_token (process 6); click → toggle selected_attention_tokens (process 7).
import type { VersionRecord } from "../../../shared/types.ts";

interface Props {
  record: VersionRecord;
  hoveredToken?: number | null;
  relatedTokens?: number[];
  selectedTokens?: Set<number>;
  onHover?: (i: number | null) => void;
  onToggle?: (i: number) => void;
  compact?: boolean;
}

export function SaliencyView({ record, hoveredToken, relatedTokens = [], selectedTokens, onHover, onToggle, compact }: Props) {
  const { tokens } = record.crossAttention;
  const max = Math.max(...record.tokenSaliency, 1e-9);
  const parts: React.ReactNode[] = [];
  let pos = 0;
  for (const t of tokens) {
    if (t.start > pos) parts.push(<span key={`g${t.index}`}>{record.prompt.slice(pos, t.start)}</span>);
    const s = (record.tokenSaliency[t.index] ?? 0) / max;
    const cls = [
      "tok",
      hoveredToken === t.index ? "hovered" : "",
      relatedTokens.includes(t.index) ? "related" : "",
      selectedTokens?.has(t.index) ? "selected" : "",
    ].join(" ");
    parts.push(
      <span
        key={t.index}
        className={cls}
        style={{ backgroundColor: `rgba(255, 99, 71, ${0.08 + s * 0.72})` }}
        title={`${t.text}: ${((record.tokenSaliency[t.index] ?? 0) * 100).toFixed(1)}% of attention`}
        onMouseEnter={onHover ? () => onHover(t.index) : undefined}
        onMouseLeave={onHover ? () => onHover(null) : undefined}
        onClick={onToggle ? () => onToggle(t.index) : undefined}
      >
        {t.text}
      </span>,
    );
    pos = t.end;
  }
  if (pos < record.prompt.length) parts.push(<span key="tail">{record.prompt.slice(pos)}</span>);
  return <p className={`saliency ${compact ? "compact" : ""}`}>{parts}</p>;
}
