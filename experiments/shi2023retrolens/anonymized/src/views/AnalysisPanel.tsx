// Process 1 output: r2 language (label), r3 metrics (numeric), r4 complexity tier (label).
import type { CodeMetrics, ComplexityTier, Language } from "../shared/types";

const METRIC_INFO: { key: keyof CodeMetrics; label: string; max: number }[] = [
  { key: "codeLines", label: "code lines", max: 200 },
  { key: "functions", label: "functions", max: 12 },
  { key: "branches", label: "branches", max: 25 },
  { key: "loops", label: "loops", max: 12 },
  { key: "maxNesting", label: "max nesting", max: 6 },
  { key: "cyclomatic", label: "cyclomatic", max: 30 },
];

export function AnalysisPanel({ language, metrics, complexity }: { language: Language; metrics: CodeMetrics; complexity: ComplexityTier }) {
  return (
    <div className="analysis">
      <div className="analysis-labels">
        <span className="chip" title="r2 · detected by [tool_1 match]">
          language: <b>{language}</b>
        </span>
        <span className={`chip tier tier-${complexity}`} title="r4 · assigned by [tool_3 assign]">
          complexity: <b>{complexity}</b>
        </span>
      </div>
      <div className="metrics" title="r3 · extracted by [tool_2 extract]">
        {METRIC_INFO.map((m) => (
          <div key={m.key} className="metric">
            <span className="metric-name">{m.label}</span>
            <span className="metric-bar">
              <span style={{ width: `${Math.min(100, (metrics[m.key] / m.max) * 100)}%` }} />
            </span>
            <span className="metric-val">{metrics[m.key]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
