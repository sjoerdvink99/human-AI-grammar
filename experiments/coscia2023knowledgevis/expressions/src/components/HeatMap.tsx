// (heat_map: artifact visual) — prompt × prompt similarity of predicted words, ordered by cluster.
import type { HeatMapData } from "../lib/views";
import { clusterColor } from "../lib/views";

interface Props {
  data: HeatMapData;
  highlightPrompts: Set<string>;
  templateIndex: (t: string) => number;
}

export function HeatMap({ data, highlightPrompts, templateIndex }: Props) {
  const n = data.prompts.length;
  if (n === 0) return <p className="empty">No prompts left after filtering.</p>;
  const label = 150;
  const size = Math.max(10, Math.min(28, Math.floor(420 / n)));
  const W = label + n * size + 8;
  const H = label + n * size + 8;
  const short = (p: HeatMapData["prompts"][number]) => `T${templateIndex(p.template) + 1} · ${p.value || "—"}`;
  const searching = highlightPrompts.size > 0;
  return (
    <svg width={W} height={H} className="heatmap">
      {data.prompts.map((p, i) => {
        const hl = highlightPrompts.has(p.id);
        return (
          <g key={p.id}>
            <rect x={label - 10} y={label + i * size + 1} width={6} height={size - 2} fill={clusterColor(p.cluster)} />
            <text x={label - 14} y={label + i * size + size / 2} textAnchor="end" dominantBaseline="middle" className={hl ? "hl" : ""}>
              <title>{p.text}</title>
              {short(p)}
            </text>
            <rect x={label + i * size + 1} y={label - 10} width={size - 2} height={6} fill={clusterColor(p.cluster)} />
            <text transform={`translate(${label + i * size + size / 2},${label - 14}) rotate(-60)`} dominantBaseline="middle" className={hl ? "hl" : ""}>
              <title>{p.text}</title>
              {short(p)}
            </text>
          </g>
        );
      })}
      {data.matrix.map((row, i) =>
        row.map((v, j) => {
          const a = data.prompts[i],
            b = data.prompts[j];
          const dim = searching && !(highlightPrompts.has(a.id) && highlightPrompts.has(b.id));
          return (
            <rect key={`${i}-${j}`} x={label + j * size} y={label + i * size} width={size - 1} height={size - 1} fill={`rgba(42,111,219,${0.05 + 0.95 * v})`} opacity={dim ? 0.25 : 1} stroke={!dim && searching ? "#d1495b" : "none"}>
              <title>{`${a.text}\n${b.text}\nsimilarity ${v.toFixed(2)}`}</title>
            </rect>
          );
        }),
      )}
    </svg>
  );
}
