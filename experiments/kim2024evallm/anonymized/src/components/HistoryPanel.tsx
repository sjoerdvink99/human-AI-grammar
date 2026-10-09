// Process 14: r4 + r3 + r10 → [compose] r48 → [translate] r49 → [human select] r50 → [extract] r51
import { useState } from "react";
import { useStore } from "../store";
import { extractSetup, historySeries } from "../../shared/tools";
import { LineChart } from "./charts";
import { Section } from "./common";

export function HistoryPanel() {
  const { history, set } = useStore();
  const [selectedId, setSelectedId] = useState<string | null>(null); // r50
  const series = historySeries(history);
  const entry = history.find((h) => h.id === selectedId);
  return (
    <Section title={`Run history (${history.length})`} id="r48 · r49"
      actions={history.length ? <button className="ghost small" onClick={() => { set({ history: [] }); setSelectedId(null); }}>Clear</button> : null}>
      <LineChart points={series.map((p) => ({ id: p.id, x: p.index, y: p.passRate, label: `Run ${p.index + 1}` }))}
        selectedId={selectedId} onSelect={setSelectedId} />
      <p className="hint">Mean pass rate (score ≥ 4) across configurations and criteria per run. Click a point to inspect it.</p>
      {entry && (
        <div className="history-entry">
          <strong>Run {history.indexOf(entry) + 1}</strong> <span className="muted">{new Date(entry.at).toLocaleString()}</span>
          <p className="small">Configs: {entry.configs.map((c) => `${c.name} (${c.model})`).join(", ")}</p>
          <table className="mini">
            <thead><tr><th>Criterion</th>{entry.configs.map((c) => <th key={c.id}>{c.name}</th>)}</tr></thead>
            <tbody>
              {entry.criteria.map((cr) => (
                <tr key={cr.id}><td>{cr.name}</td>{entry.configs.map((c) => {
                  const s = entry.summaries.find((x) => x.configId === c.id && x.criterionId === cr.id);
                  return <td key={c.id}>{s ? `${s.mean.toFixed(2)} · ${Math.round(s.passRate * 100)}%` : "–"}</td>;
                })}</tr>
              ))}
            </tbody>
          </table>
          {/* [tool_1 extract] r50 → r51 restored setup */}
          <button onClick={() => set(extractSetup(entry))}>Restore these configurations & criteria</button>
        </div>
      )}
    </Section>
  );
}
