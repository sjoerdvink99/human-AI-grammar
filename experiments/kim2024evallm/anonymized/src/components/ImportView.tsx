// Process 15: r1 + r52 (inputs) + r53 (outputs) + r3 → [compose] r54 → [model_2 evaluate] r55 → [tool_1 evaluate] r56, r57
import { useMemo, useState } from "react";
import { useStore } from "../store";
import { runImportEval } from "../pipelines";
import { parsePairs, scoreOutputs, summarizeByCriterion, uid } from "../../shared/tools";
import type { Output, TextItem } from "../../shared/types";
import { BarChart, scoreColor } from "./charts";
import { ErrorNote, ProgressBar, Section, useAction } from "./common";

export function ImportView() {
  const { importInputs, importOutputs, importEvals, criteria, prompt, progress, set } = useStore();
  const [raw, setRaw] = useState("");
  const act = useAction();
  const summary = useMemo(() => summarizeByCriterion(importOutputs, importEvals), [importOutputs, importEvals]); // r56
  const scores = useMemo(() => new Map(scoreOutputs(importEvals).map((s) => [s.outputId, s.overall])), [importEvals]); // r57

  const load = () => {
    const pairs = parsePairs(raw);
    const inputs: TextItem[] = [], outputs: Output[] = [];
    for (const p of pairs) {
      const id = uid("imp");
      inputs.push({ id, text: p.input });
      outputs.push({ id: uid("io"), inputId: id, configId: "imported", rep: 0, text: p.output });
    }
    set({ importInputs: inputs, importOutputs: outputs, importEvals: [] });
  };

  return (
    <div className="single">
      <Section title="Evaluate existing outputs" id="r52 · r53">
        <p className="hint">Paste logged input/output pairs as JSONL (<code>{'{"input": "...", "output": "..."}'}</code>), a JSON array, or one pair per line separated by a tab or <code>|||</code>. They are judged with the workbench prompt as task description and the current criteria.</p>
        <textarea rows={6} value={raw} onChange={(e) => setRaw(e.target.value)} placeholder={'{"input": "Where is my order?", "output": "It ships tomorrow."}'} />
        <div className="row">
          <button disabled={!raw.trim()} onClick={load}>Load pairs</button>
          <span className="muted small">{importOutputs.length} pairs loaded · task: “{prompt.slice(0, 60)}…”</span>
          <button className="primary" disabled={!importOutputs.length || !criteria.length || act.busy} onClick={() => act.run(runImportEval)}>{act.busy ? "Judging…" : "Evaluate"}</button>
        </div>
        <ProgressBar p={progress.import} />
        <ErrorNote error={act.error} />
      </Section>
      {summary.length > 0 && (
        <Section title="Summary" id="r56">
          <BarChart format={(v) => v.toFixed(2)} bars={summary.map((s) => ({
            key: s.criterionId, label: criteria.find((c) => c.id === s.criterionId)?.name ?? s.criterionId, value: s.mean, max: 5, sub: `${Math.round(s.passRate * 100)}% pass`,
          }))} />
        </Section>
      )}
      {importOutputs.length > 0 && (
        <Section title="Pairs" id="r52 · r53 · r55 · r57">
          <table className="data">
            <thead><tr><th>Input</th><th>Output</th><th>Mean</th><th>Per criterion</th></tr></thead>
            <tbody>
              {importOutputs.map((o) => {
                const sc = scores.get(o.id);
                return (
                  <tr key={o.id}>
                    <td>{importInputs.find((i) => i.id === o.inputId)?.text}</td>
                    <td className="output-text">{o.text}</td>
                    <td>{sc !== undefined ? <span className="badge" style={{ background: scoreColor(sc) }}>{sc.toFixed(1)}</span> : "–"}</td>
                    <td>{importEvals.filter((e) => e.outputId === o.id).map((e) => (
                      <div key={e.criterionId} className="small" title={e.rationale}><span className="dot" style={{ background: scoreColor(e.score) }} /> {criteria.find((c) => c.id === e.criterionId)?.name}: <b>{e.score}</b> — {e.rationale}</div>
                    ))}</td>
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
