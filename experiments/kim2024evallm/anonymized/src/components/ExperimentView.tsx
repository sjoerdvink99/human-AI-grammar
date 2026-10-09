// Processes 10–13: experiment over clustered dataset, heatmap drill-down, meta-judge audit and drill-down.
import { useMemo, useState } from "react";
import { useStore } from "../store";
import { runExperiment, runMetaJudge } from "../pipelines";
import { heatmapMatrix, summarizeExperiment, summarizeMeta } from "../../shared/tools";
import { BarChart, Heatmap, scoreColor } from "./charts";
import { ErrorNote, ProgressBar, Section, useAction } from "./common";
import { clusterColor } from "./DatasetView";

export function ExperimentView({ openDataset }: { openDataset: () => void }) {
  const s = useStore();
  const { configs, clusters, experimentSpec: spec, experimentInputs, experimentOutputs, experimentEvals, metaVerdicts, criteria, progress, set } = s;
  const clusterIds = [...new Set(Object.values(clusters))].sort();
  const [critFilter, setCritFilter] = useState<string>("");
  const [cell, setCell] = useState<{ row: string; col: string } | null>(null); // r44
  const [metaSel, setMetaSel] = useState<string | null>(null); // r46
  const exp = useAction();
  const meta = useAction();
  const setSpec = (p: Partial<typeof spec>) => set({ experimentSpec: { ...spec, ...p } });
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  // [tool_1 evaluate] r35 → r36, r37, r38 ; [tool_1 translate] → r39
  const summary = useMemo(() => summarizeExperiment(experimentOutputs, experimentEvals, clusters), [experimentOutputs, experimentEvals, clusters]);
  const matrix = useMemo(() => heatmapMatrix(summary.cells, critFilter || null), [summary, critFilter]);
  // [tool_1 evaluate] r35 + r40 → r41, r42 ; [tool_1 translate] → r43
  const metaSummary = useMemo(() => summarizeMeta(experimentEvals, metaVerdicts), [experimentEvals, metaVerdicts]);

  const cfgName = (id: string) => configs.find((c) => c.id === id)?.name ?? id;
  const critName = (id: string) => criteria.find((c) => c.id === id)?.name ?? id;
  const inputText = (id: string) => experimentInputs.find((i) => i.id === id)?.text ?? "";

  // [tool_1 select] r44 → r45
  const drill = cell ? experimentOutputs.filter((o) => o.configId === cell.row && clusters[o.inputId] === cell.col) : [];
  // [tool_1 select] r46 → r47
  const metaDrill = metaSel ? metaVerdicts.filter((v) => v.criterionId === metaSel) : [];

  return (
    <div className="single">
      <Section title="Experiment setup" id="r30">
        {!clusterIds.length ? (
          <p>Cluster the dataset first so inputs can be sampled per cluster. <button className="ghost" onClick={openDataset}>Go to dataset →</button></p>
        ) : (
          <>
            <div className="row wrap">
              <strong className="small">Configurations:</strong>
              {configs.map((c) => (
                <label key={c.id} className="check"><input type="checkbox" checked={spec.configIds.length === 0 || spec.configIds.includes(c.id)}
                  onChange={() => setSpec({ configIds: toggle(spec.configIds.length ? spec.configIds : configs.map((x) => x.id), c.id) })} />{c.name} ({c.model})</label>
              ))}
            </div>
            <div className="row wrap">
              <strong className="small">Clusters:</strong>
              {clusterIds.map((c) => (
                <label key={c} className="check"><input type="checkbox" checked={spec.clusterIds.length === 0 || spec.clusterIds.includes(c)}
                  onChange={() => setSpec({ clusterIds: toggle(spec.clusterIds.length ? spec.clusterIds : clusterIds, c) })} />
                  <span className="tag" style={{ background: clusterColor(c) }}>{c}</span></label>
              ))}
            </div>
            <div className="row">
              <label>Inputs per cluster <input type="number" min={1} max={20} value={spec.perCluster} onChange={(e) => setSpec({ perCluster: Math.max(1, +e.target.value || 1) })} /></label>
              <label>Seed <input type="number" value={spec.seed} onChange={(e) => setSpec({ seed: +e.target.value || 1 })} /></label>
              <button className="primary" disabled={exp.busy} onClick={() => { setCell(null); setMetaSel(null); exp.run(runExperiment); }}>{exp.busy ? "Running…" : "▶ Run experiment"}</button>
            </div>
            <p className="hint">Uses the workbench prompt and criteria. Judge model and repetitions come from the run settings.</p>
          </>
        )}
        <ProgressBar p={progress.experiment} />
        <ErrorNote error={exp.error} />
      </Section>

      {summary.cells.length > 0 && (
        <div className="two">
          <Section title="Mean score by configuration × cluster" id="r36 → r39"
            actions={<select value={critFilter} onChange={(e) => setCritFilter(e.target.value)}><option value="">All criteria</option>{criteria.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}>
            <Heatmap {...matrix} rowLabel={cfgName} colLabel={(c) => c} selected={cell} onSelect={(row, col) => setCell({ row, col })} />
            <div className="row wrap small">
              <span><strong>Per config</strong> <code className="rid">r37</code>: {Object.entries(summary.perConfig).map(([k, v]) => `${cfgName(k)} ${v.toFixed(2)}`).join(" · ")}</span>
            </div>
            <div className="row wrap small">
              <span><strong>Per cluster</strong> <code className="rid">r38</code>: {Object.entries(summary.perCluster).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(" · ")}</span>
            </div>
            <p className="hint">Click a cell to see its outputs.</p>
          </Section>

          <Section title="Judge audit by a second model" id="r40 → r43"
            actions={<button disabled={meta.busy || exp.busy || !s.experimentRequests.length} onClick={() => { setMetaSel(null); meta.run(runMetaJudge); }}>{meta.busy ? "Auditing…" : metaVerdicts.length ? "↻ Re-audit" : "Audit judge"}</button>}>
            <ProgressBar p={progress.meta} />
            <ErrorNote error={meta.error} />
            {metaSummary.length ? (
              <>
                <BarChart format={(v) => `${Math.round(v * 100)}%`} onSelect={setMetaSel}
                  bars={metaSummary.map((m) => ({ key: m.criterionId, label: critName(m.criterionId), value: m.agreementRate, max: 1, sub: `|Δ| ${m.meanAbsDiff.toFixed(2)} · n=${m.n}`, selected: m.criterionId === metaSel }))} />
                <p className="hint">Share of judge scores the auditor (sonnet) agrees with. Click a bar to inspect verdicts.</p>
              </>
            ) : <p className="muted small">An independent model re-checks every judge score of this experiment.</p>}
          </Section>
        </div>
      )}

      {cell && ( // r45
        <Section title={`Outputs: ${cfgName(cell.row)} × ${cell.col} (${drill.length})`} id="r45" actions={<button className="icon" onClick={() => setCell(null)}>×</button>}>
          <table className="data">
            <thead><tr><th>Input</th><th>Output</th><th>Scores</th></tr></thead>
            <tbody>
              {drill.map((o) => (
                <tr key={o.id}>
                  <td>{inputText(o.inputId)}</td>
                  <td className="output-text">{o.text}</td>
                  <td>{experimentEvals.filter((e) => e.outputId === o.id && (!critFilter || e.criterionId === critFilter)).map((e) => (
                    <div key={e.criterionId} className="small" title={e.rationale}><span className="dot" style={{ background: scoreColor(e.score) }} /> {critName(e.criterionId)}: <b>{e.score}</b></div>
                  ))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      {metaSel && ( // r47
        <Section title={`Audit verdicts: ${critName(metaSel)}`} id="r47" actions={<button className="icon" onClick={() => setMetaSel(null)}>×</button>}>
          <table className="data">
            <thead><tr><th>Output</th><th>Judge</th><th>Auditor</th><th>Reason</th></tr></thead>
            <tbody>
              {[...metaDrill].sort((a, b) => Number(a.agrees) - Number(b.agrees)).map((v) => {
                const e = experimentEvals.find((x) => x.outputId === v.outputId && x.criterionId === v.criterionId);
                const o = experimentOutputs.find((x) => x.id === v.outputId);
                return (
                  <tr key={v.outputId} className={v.agrees ? "" : "disagree"}>
                    <td className="output-text clamp">{o?.text}</td>
                    <td title={e?.rationale}><b>{e?.score ?? "–"}</b></td>
                    <td><b>{v.suggestedScore}</b> {v.agrees ? "✓" : "✗"}</td>
                    <td className="small">{v.reason}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Section>
      )}
    </div>
  );
}
