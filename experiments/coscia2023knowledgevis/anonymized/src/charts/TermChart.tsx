// r8: artifact visual — top terms for one label.
// Process 2: [human specify] r10 (label menu) -> [human select] r11 (click a term) -> [tool_1 modify] r8_2.
import { scaleBand, scaleLinear } from "d3";
import type { Prediction } from "../../shared/types";
import { termFrequencies } from "../../shared/tool1";
import { labelColor } from "../colors";

interface Props {
  predictions: Prediction[];
  labelOrder: string[];
  focusLabel: string; // r10
  setFocusLabel: (l: string) => void;
  excludedTerms: string[]; // r11
  setExcludedTerms: (t: string[]) => void;
  matches: Set<string> | null;
}

const W = 420;
const H = 300;
const M = { top: 6, right: 30, bottom: 6, left: 100 };

export function TermChart(p: Props) {
  const terms = termFrequencies(p.predictions, p.focusLabel, p.excludedTerms);
  const matchedTerms = p.matches
    ? termFrequencies(p.predictions.filter((x) => p.matches!.has(x.id)), p.focusLabel, p.excludedTerms, 1000)
    : [];
  const matchCount = new Map(matchedTerms.map((t) => [t.term, t.count]));
  const y = scaleBand(terms.map((t) => t.term), [M.top, H - M.bottom]).padding(0.2);
  const x = scaleLinear([0, Math.max(1, ...terms.map((t) => t.count))], [M.left, W - M.right]);
  const color = p.focusLabel ? labelColor(p.focusLabel, p.labelOrder) : "#4e79a7";

  return (
    <figure className="chart">
      <figcaption>
        Top terms <span className="rid">r8</span>
        <select value={p.focusLabel} onChange={(e) => p.setFocusLabel(e.target.value)} title="Label shown (r10)">
          <option value="">all labels</option>
          {p.labelOrder.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
      </figcaption>
      {terms.length === 0 ? (
        <p className="muted empty">No terms for this selection.</p>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} role="img">
          {terms.map((t) => (
            <g
              key={t.term}
              className="clickable"
              onClick={() => p.setExcludedTerms([...p.excludedTerms, t.term])}
            >
              <title>Click to exclude “{t.term}” ({t.count} texts)</title>
              <rect x={0} y={y(t.term)} width={W} height={y.bandwidth()} fill="transparent" />
              <text x={M.left - 6} y={y(t.term)! + y.bandwidth() / 2} textAnchor="end" dominantBaseline="middle" className="tick">
                {t.term}
              </text>
              <rect x={x(0)} y={y(t.term)} width={x(t.count) - x(0)} height={y.bandwidth()} fill={color} opacity={p.matches ? 0.35 : 1} />
              {p.matches && (matchCount.get(t.term) ?? 0) > 0 && (
                <rect x={x(0)} y={y(t.term)! + y.bandwidth() * 0.2} width={x(matchCount.get(t.term)!) - x(0)} height={y.bandwidth() * 0.6} fill="#222" />
              )}
              <text x={x(t.count) + 4} y={y(t.term)! + y.bandwidth() / 2} dominantBaseline="middle" className="tick">
                {t.count}
              </text>
            </g>
          ))}
        </svg>
      )}
      <div className="chips">
        {p.excludedTerms.length > 0 && <span className="muted">Excluded (r11):</span>}
        {p.excludedTerms.map((t) => (
          <button key={t} className="chip" onClick={() => p.setExcludedTerms(p.excludedTerms.filter((x) => x !== t))} title="Restore">
            {t} ×
          </button>
        ))}
        {p.excludedTerms.length === 0 && <span className="muted">Click a term to exclude it.</span>}
      </div>
    </figure>
  );
}
