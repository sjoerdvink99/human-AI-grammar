// Process 4: r4 -[tool_4 extract]-> r21* -[human assign]-> r22*
import { useEffect, useState } from "react";
import { api, type ClientState } from "./api";
import type { FeatureItem } from "../../server/tools/tool4_tasks";

export function FeaturesView({
  state,
  setState,
  setError,
}: {
  state: ClientState;
  setState: (s: ClientState) => void;
  setError: (e: string) => void;
}) {
  const [features, setFeatures] = useState<FeatureItem[] | null>(null);
  const [filter, setFilter] = useState("");
  const [onlyTagged, setOnlyTagged] = useState(false);

  useEffect(() => {
    api<FeatureItem[]>("p4/features").then(setFeatures, (e) => setError(e.message));
  }, [state.selection, setError]);

  const labels = [...new Set([...state.trainingSet.map((r) => r.label), ...Object.values(state.seedLabels)])];
  const assign = (term: string, label: string) =>
    api("p4/assign", { term, label }).then(setState, (e) => setError(e.message));

  if (!features) return <section className="card">Extracting features…</section>;
  const maxDf = Math.max(1, ...features.map((f) => f.df));
  const shown = features.filter(
    (f) => (!filter || f.term.includes(filter.toLowerCase())) && (!onlyTagged || state.featureLabels[f.term]),
  );

  return (
    <section className="card">
      <div className="card-head">
        <h2>Features <small>{features.length} terms in ≥ 2 selected documents</small></h2>
        <div className="row">
          <input placeholder="Filter terms…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <label><input type="checkbox" checked={onlyTagged} onChange={(e) => setOnlyTagged(e.target.checked)} /> tagged only</label>
        </div>
      </div>
      <p className="muted">Tag terms with the label they indicate. Tags are shown next to classifier explanations while teaching.</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>term</th><th>documents</th><th>mean tf-idf</th><th>tag</th></tr></thead>
          <tbody>
            {shown.slice(0, 400).map((f) => (
              <tr key={f.term}>
                <td className="mono">{f.term}</td>
                <td><span className="bar inline"><span style={{ width: `${(f.df / maxDf) * 100}%` }} /></span> {f.df}</td>
                <td>{f.meanTfidf.toFixed(3)}</td>
                <td>
                  <select value={state.featureLabels[f.term] ?? ""} onChange={(e) => assign(f.term, e.target.value)}>
                    <option value="">—</option>
                    {labels.map((l) => <option key={l} value={l}>{l}</option>)}
                    <option value="irrelevant">irrelevant</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
