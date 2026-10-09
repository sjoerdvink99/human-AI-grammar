// r7: artifact visual — label distribution, stacked by agreement (r6). Search matches (r16) outlined.
import { scaleBand, scaleLinear } from "d3";
import { AGREEMENTS, type Assessment, type Prediction } from "../../shared/types";
import { labelDistribution } from "../../shared/tool1";
import { AGREEMENT_COLORS } from "../colors";

interface Props {
  predictions: Prediction[];
  assessments: Assessment[];
  labelOrder: string[];
  matches: Set<string> | null;
}

const W = 420;
const H = 240;
const M = { top: 10, right: 40, bottom: 20, left: 90 };

export function DistributionChart({ predictions, assessments, labelOrder, matches }: Props) {
  const bars = labelDistribution(predictions, assessments, labelOrder);
  const y = scaleBand(bars.map((b) => b.label), [M.top, H - M.bottom]).padding(0.25);
  const x = scaleLinear([0, Math.max(1, ...bars.map((b) => b.total))], [M.left, W - M.right]);
  const matchCount = (label: string) => predictions.filter((p) => p.label === label && matches?.has(p.id)).length;
  const present = AGREEMENTS.filter((a) => bars.some((b) => b.byAgreement[a] > 0));

  return (
    <figure className="chart">
      <figcaption>
        Label distribution <span className="rid">r7</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img">
        {bars.map((b) => {
          let x0 = x(0);
          return (
            <g key={b.label}>
              <text x={M.left - 6} y={y(b.label)! + y.bandwidth() / 2} textAnchor="end" dominantBaseline="middle" className="tick">
                {b.label}
              </text>
              {AGREEMENTS.map((a) => {
                const w = x(b.byAgreement[a]) - x(0);
                const rect = w > 0 && (
                  <rect key={a} x={x0} y={y(b.label)} width={w} height={y.bandwidth()} fill={AGREEMENT_COLORS[a]} opacity={matches ? 0.35 : 1}>
                    <title>
                      {b.label} · {a}: {b.byAgreement[a]}
                    </title>
                  </rect>
                );
                x0 += w;
                return rect;
              })}
              {matches && matchCount(b.label) > 0 && (
                <rect
                  x={x(0)}
                  y={y(b.label)! + y.bandwidth() * 0.2}
                  width={x(matchCount(b.label)) - x(0)}
                  height={y.bandwidth() * 0.6}
                  fill="#222"
                >
                  <title>{matchCount(b.label)} matching rows</title>
                </rect>
              )}
              <text x={x(b.total) + 4} y={y(b.label)! + y.bandwidth() / 2} dominantBaseline="middle" className="tick">
                {matches ? `${matchCount(b.label)}/${b.total}` : b.total}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="legend">
        {present.map((a) => (
          <span key={a}>
            <i style={{ background: AGREEMENT_COLORS[a] }} /> {a}
          </span>
        ))}
        {matches && (
          <span>
            <i style={{ background: "#222" }} /> search match
          </span>
        )}
      </div>
    </figure>
  );
}
