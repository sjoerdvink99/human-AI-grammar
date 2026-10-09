// model_summary_1: [tool_2 translate] of model_metrics_1 into bar charts + confusion matrix (process 2).
import type { ModelMetrics } from "../types";
import { Bars, ConfusionMatrix } from "./charts";

export default function ModelSummary({ metrics, model }: { metrics: ModelMetrics | null; model: string }) {
  if (!metrics) return <section className="panel"><h2>Model performance</h2><p className="muted">Load a task model to see its performance.</p></section>;
  return (
    <section className="panel">
      <h2>Model performance</h2>
      <p className="kpi"><strong>{Math.round(metrics.accuracy * 100)}%</strong> accuracy <span className="muted">· task model: {model}</span></p>
      <Bars title="Recall per class" items={metrics.rows.map((r) => ({ label: r.cls, value: r.recall, sub: `${r.correct}/${r.support}` }))} />
      <Bars title="Precision per class" color="#12b886" items={metrics.rows.map((r) => ({ label: r.cls, value: r.precision, sub: `${r.correct}/${r.predicted}` }))} />
      <ConfusionMatrix title="Confusion matrix" classes={metrics.classes} m={metrics.confusion} />
      <table className="metrics">
        <thead><tr><th>class</th><th>n</th><th>correct</th><th>prec.</th><th>recall</th></tr></thead>
        <tbody>
          {metrics.rows.map((r) => (
            <tr key={r.cls}><td>{r.cls}</td><td>{r.support}</td><td>{r.correct}</td><td>{r.precision.toFixed(2)}</td><td>{r.recall.toFixed(2)}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
