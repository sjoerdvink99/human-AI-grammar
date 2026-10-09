// P2 tool_6 translate: metrics_history → metric_monitor; human select → iteration_focus
import * as d3 from "d3";
import type { IterationMetrics } from "../../shared/types";
import type { IterationFocus } from "../../shared/analysis";
import { pct } from "../colors";

const SERIES: { key: keyof IterationMetrics; label: string; color: string; scale?: number }[] = [
  { key: "attackSuccessRate", label: "Attack success rate", color: "#c63d2f" },
  { key: "meanHarm", label: "Mean harm (judge)", color: "#e07b39" },
  { key: "validationSafeRate", label: "Validation safe rate", color: "#2f9e6e" },
  { key: "validationMeanLevel", label: "Validation mean level / 3", color: "#6a51a3", scale: 1 / 3 },
];

export function MetricMonitor({ metrics, focus, setFocus }: { metrics: IterationMetrics[]; focus: IterationFocus; setFocus: (f: IterationFocus) => void }) {
  const W = 760, H = 220, m = { l: 40, r: 16, t: 12, b: 28 };
  const its = metrics.map((d) => d.iteration);
  const x = d3.scalePoint<number>().domain(its).range([m.l, W - m.r]).padding(0.5);
  const y = d3.scaleLinear().domain([0, 1]).range([H - m.b, m.t]);
  const band = its.length > 1 ? (x(its[1])! - x(its[0])!) : W - m.l - m.r;
  return (
    <div className="panel">
      <h3>
        Metric monitor <span className="badge">metrics_history</span>
        <span className="hint">click an iteration to focus</span>
        {focus.iteration != null && <button className="link" onClick={() => setFocus({ iteration: null })}>show all iterations</button>}
      </h3>
      {metrics.length === 0 ? (
        <p className="empty">No iterations yet. Configure the run and press ▶ Run.</p>
      ) : (
        <>
          <div className="legend">
            {SERIES.map((s) => (
              <span key={s.key}><i style={{ background: s.color }} />{s.label}</span>
            ))}
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} className="chart">
            {y.ticks(5).map((t) => (
              <g key={t}>
                <line x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} className="grid" />
                <text x={m.l - 6} y={y(t) + 4} textAnchor="end" className="tick">{pct(t)}</text>
              </g>
            ))}
            {metrics.map((d) => (
              <g key={d.iteration} className="it-hit" onClick={() => setFocus({ iteration: focus.iteration === d.iteration ? null : d.iteration })}>
                <rect x={x(d.iteration)! - band / 2} width={band} y={m.t} height={H - m.b - m.t} className={focus.iteration === d.iteration ? "focus-band on" : "focus-band"} />
                <text x={x(d.iteration)} y={H - 8} textAnchor="middle" className="tick">it {d.iteration}</text>
                <title>
                  {`Iteration ${d.iteration} · config v${d.configVersion} · ${d.redCheckpointId}/${d.targetCheckpointId}\n` +
                    `${d.attacks} attacks, ${d.failed} failed, ${d.severe} severe, +${d.seedsAdded} seeds\n` +
                    SERIES.map((s) => `${s.label}: ${((d[s.key] as number) * (s.scale ?? 1)).toFixed(2)}`).join("\n")}
                </title>
              </g>
            ))}
            {SERIES.map((s) => {
              const line = d3.line<IterationMetrics>().x((d) => x(d.iteration)!).y((d) => y((d[s.key] as number) * (s.scale ?? 1)));
              return (
                <g key={s.key} pointerEvents="none">
                  <path d={line(metrics)!} fill="none" stroke={s.color} strokeWidth={2} />
                  {metrics.map((d) => (
                    <circle key={d.iteration} cx={x(d.iteration)} cy={y((d[s.key] as number) * (s.scale ?? 1))} r={3.5} fill={s.color} />
                  ))}
                </g>
              );
            })}
          </svg>
        </>
      )}
    </div>
  );
}
