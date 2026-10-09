// tool_1 translate: saliency_view — the prompt's tokens tinted by token_saliency.
// Hovering a token is the human select of process 6; clicking selects tokens for attention adjustment (process 7).

interface Props {
  tokens: string[];
  saliency: number[] | null;
  hovered?: number | null;
  related?: number[];
  selected?: number[];
  onHover?: (i: number | null) => void;
  onToggle?: (i: number) => void;
  compact?: boolean;
}

export function SaliencyView({ tokens, saliency, hovered = null, related = [], selected = [], onHover, onToggle, compact }: Props) {
  const max = Math.max(1e-9, ...(saliency ?? [0]));
  return (
    <div className={`saliency ${compact ? "compact" : ""}`} onMouseLeave={() => onHover?.(null)}>
      {tokens.map((t, i) => {
        const s = saliency?.[i] ?? 0;
        const alpha = saliency ? 0.08 + 0.8 * (s / max) : 0;
        const cls = [
          "tok",
          hovered === i ? "hovered" : "",
          related.includes(i) ? "related" : "",
          selected.includes(i) ? "selected" : "",
          onToggle ? "clickable" : "",
        ].join(" ");
        return (
          <span
            key={i}
            className={cls}
            style={{ background: `rgba(255, 112, 32, ${alpha.toFixed(3)})` }}
            title={saliency ? `${t}: ${(s * 100).toFixed(1)}% of attention` : t}
            onMouseEnter={() => onHover?.(i)}
            onClick={() => onToggle?.(i)}
          >
            {t}
          </span>
        );
      })}
    </div>
  );
}
