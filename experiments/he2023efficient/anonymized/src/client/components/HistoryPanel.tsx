// Earlier rounds of the loop (kept for comparison and as model_2's training signal).
import type { Round } from "../../shared/types.ts";

export function HistoryPanel({ rounds }: { rounds: Round[] }) {
  if (!rounds.length) return null;
  return (
    <section className="panel">
      <h2>Rounds</h2>
      <table className="history">
        <thead>
          <tr><th>#</th><th>focus</th><th>views used</th><th>label</th><th>n</th><th>model</th><th>changed</th></tr>
        </thead>
        <tbody>
          {[...rounds].reverse().map((r) => (
            <tr key={r.index}>
              <td>{r.index}</td>
              <td>{r.spec.focus}</td>
              <td className="tiny">{r.usedViews.map((v) => v.replace("|", "×")).join(", ")}</td>
              <td>{r.label}</td>
              <td className="num">{r.labelledCount}</td>
              <td>v{r.predictionsVersion}</td>
              <td className="num">{r.changedPredictions}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
