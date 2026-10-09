// r12 dataset. Process 2 (human select → r2), Process 3 (model_3 translate → r13, tool_2 assign → r14),
// Process 4 (tool_1 select r12 + r14 → r2).
import { useMemo, useState } from "react";
import { useStore } from "../store";
import { runClustering } from "../pipelines";
import { parseItems, stratifiedSample, uid } from "../../shared/tools";
import { ErrorNote, ProgressBar, Section, useAction } from "./common";

const FEATURE_SHORT = ["question", "negative", "positive", "billing", "shipping", "account", "defect", "software", "info-seeking", "action request", "technical", "urgent"];
const CLUSTER_COLORS = ["#4e79a7", "#f28e2b", "#59a14f", "#b07aa1", "#e15759", "#76b7b2", "#edc948", "#9c755f"];
export const clusterColor = (c: string) => CLUSTER_COLORS[(parseInt(c.replace(/\D/g, ""), 10) - 1) % CLUSTER_COLORS.length] ?? "#999";

export function DatasetView({ done }: { done: () => void }) {
  const { dataset, testInputs, features, clusters, progress, set } = useStore();
  const [paste, setPaste] = useState("");
  const [k, setK] = useState(4);
  const [perCluster, setPerCluster] = useState(1);
  const [filter, setFilter] = useState<string | null>(null);
  const act = useAction();
  const selected = new Set(testInputs.map((t) => t.id));
  const clusterIds = [...new Set(Object.values(clusters))].sort();

  // r13 summarised per cluster: the dimensions with highest mean
  const profiles = useMemo(() => Object.fromEntries(clusterIds.map((c) => {
    const vs = dataset.filter((d) => clusters[d.id] === c && features[d.id]).map((d) => features[d.id]);
    const means = FEATURE_SHORT.map((_, i) => vs.reduce((s, v) => s + v[i], 0) / (vs.length || 1));
    const top = means.map((m, i) => [m, i] as const).sort((a, b) => b[0] - a[0]).slice(0, 3);
    return [c, { size: vs.length, top }];
  })), [clusterIds.join(), dataset, features, clusters]);

  const toggle = (id: string) => { // Process 2 [human select]
    const item = dataset.find((d) => d.id === id)!;
    set({ testInputs: selected.has(id) ? testInputs.filter((t) => t.id !== id) : [...testInputs, item] });
  };

  return (
    <div className="dataset">
      <div className="col setup">
        <Section title="Add items to the dataset" id="r12">
          <textarea rows={6} placeholder="Paste inputs, one per line" value={paste} onChange={(e) => setPaste(e.target.value)} />
          <div className="row">
            <button disabled={!paste.trim()} onClick={() => { set({ dataset: [...dataset, ...parseItems(paste).map((text) => ({ id: uid("d"), text }))] }); setPaste(""); }}>Add lines</button>
            <label className="file">Upload .txt/.csv/.jsonl<input type="file" accept=".txt,.csv,.jsonl,.json" onChange={async (e) => {
              const f = e.target.files?.[0]; if (!f) return;
              const raw = await f.text();
              const texts = f.name.endsWith(".jsonl") ? raw.split("\n").filter(Boolean).map((l) => { try { const o = JSON.parse(l); return String(o.text ?? o.input ?? Object.values(o)[0]); } catch { return l; } }) : parseItems(raw);
              set({ dataset: [...dataset, ...texts.map((text) => ({ id: uid("d"), text }))] });
            }} /></label>
          </div>
        </Section>
        <Section title="Cluster the dataset" id="r13 · r14">
          <p className="hint">The model rates every item on 12 semantic dimensions; k-means groups the resulting vectors.</p>
          <div className="row">
            <label>Clusters <input type="number" min={2} max={8} value={k} onChange={(e) => setK(Math.max(2, Math.min(8, +e.target.value || 2)))} /></label>
            <button disabled={act.busy || dataset.length < 2} onClick={() => act.run(() => runClustering(k))}>{act.busy ? "Clustering…" : clusterIds.length ? "↻ Re-cluster" : "Cluster"}</button>
          </div>
          <ProgressBar p={progress.cluster} />
          <ErrorNote error={act.error} />
          {clusterIds.map((c) => (
            <button key={c} className={`cluster-row ${filter === c ? "sel" : ""}`} onClick={() => setFilter(filter === c ? null : c)}>
              <span className="tag" style={{ background: clusterColor(c) }}>{c}</span>
              <span className="small">{profiles[c]?.size} items · {profiles[c]?.top.map(([m, i]) => `${FEATURE_SHORT[i]} ${m.toFixed(1)}`).join(", ")}</span>
            </button>
          ))}
        </Section>
        {clusterIds.length > 0 && (
          <Section title="Diverse sample" id="P4 → r2">
            <div className="row">
              <label>Per cluster <input type="number" min={1} max={10} value={perCluster} onChange={(e) => setPerCluster(Math.max(1, +e.target.value || 1))} /></label>
              <button onClick={() => set({ testInputs: stratifiedSample(dataset, clusters, null, perCluster, Date.now() % 100000) })}>Use as test inputs</button>
            </div>
          </Section>
        )}
      </div>
      <div className="col main">
        <Section title={`Dataset (${dataset.length}) · ${selected.size} selected as test inputs`} id="r12 → r2"
          actions={<div className="row"><button className="ghost small" onClick={() => set({ testInputs: [] })}>Clear selection</button><button className="small" onClick={done}>Back to workbench →</button></div>}>
          <table className="data">
            <tbody>
              {dataset.filter((d) => !filter || clusters[d.id] === filter).map((d) => (
                <tr key={d.id} className={selected.has(d.id) ? "on" : ""} onClick={() => toggle(d.id)}>
                  <td><input type="checkbox" checked={selected.has(d.id)} readOnly aria-label="Use as test input" /></td>
                  <td>{clusters[d.id] && <span className="tag" style={{ background: clusterColor(clusters[d.id]) }}>{clusters[d.id]}</span>}</td>
                  <td className="grow">{d.text}</td>
                  <td><button className="icon" title="Delete from dataset" onClick={(e) => { e.stopPropagation(); set({ dataset: dataset.filter((x) => x.id !== d.id), testInputs: testInputs.filter((x) => x.id !== d.id) }); }}>×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      </div>
    </div>
  );
}
