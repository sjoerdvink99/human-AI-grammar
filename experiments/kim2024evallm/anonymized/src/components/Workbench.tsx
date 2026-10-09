// Process 1 main view: run, results grid (r7, r9, r11), summary (r10), detail drawer (P8), history (P14).
import { useMemo, useState } from "react";
import { useStore } from "../store";
import { runWorkbench } from "../pipelines";
import { scoreOutputs, summarizeByCriterion } from "../../shared/tools";
import type { Evaluation } from "../../shared/types";
import { ConfigPanel, PromptEditor, TestInputsPanel } from "./SetupPanel";
import { CriteriaPanel } from "./CriteriaPanel";
import { EvalDetail } from "./EvalDetail";
import { HistoryPanel } from "./HistoryPanel";
import { BarChart, scoreColor } from "./charts";
import { ErrorNote, ProgressBar, Section, useAction } from "./common";

export function Workbench({ openDataset }: { openDataset: () => void }) {
  const { testInputs, configs, criteria, outputs, evaluations, history, progress, runSettings } = useStore();
  const [selected, setSelected] = useState<Evaluation | null>(null); // r20
  const act = useAction();
  // [tool_1 evaluate] r9 → r10, r11
  const summaries = useMemo(() => summarizeByCriterion(outputs, evaluations), [outputs, evaluations]);
  const overall = useMemo(() => new Map(scoreOutputs(evaluations).map((s) => [s.outputId, s.overall])), [evaluations]);
  const cfgName = (id: string) => configs.find((c) => c.id === id)?.name ?? "(removed config)";
  const cfgIds = [...new Set(outputs.map((o) => o.configId))];
  const prev = history.length > 1 ? history[history.length - 2] : null;

  return (
    <div className="workbench">
      <div className="col setup">
        <PromptEditor />
        <TestInputsPanel onOpenDataset={openDataset} />
        <CriteriaPanel />
        <ConfigPanel />
      </div>
      <div className="col main">
        <div className="runbar">
          <button className="primary" disabled={act.busy} onClick={() => act.run(runWorkbench)}>
            {act.busy ? "Running…" : outputs.length ? "↻ Run again with edited prompt" : "▶ Generate & evaluate"}
          </button>
          <span className="muted small">{testInputs.length} inputs × {configs.length} configs × {runSettings.repetitions} reps · {criteria.length} criteria</span>
          <ProgressBar p={progress.workbench} />
        </div>
        <ErrorNote error={act.error} />

        {summaries.length > 0 && (
          <Section title="Summary by criterion" id="r10 · r11">
            <div className="summary-grid">
              {criteria.map((cr) => {
                const rows = summaries.filter((s) => s.criterionId === cr.id);
                if (!rows.length) return null;
                return (
                  <div key={cr.id}>
                    <h4>{cr.name}</h4>
                    <BarChart format={(v) => v.toFixed(2)} bars={rows.map((s) => {
                      const p = prev?.summaries.find((x) => x.configId === s.configId && x.criterionId === s.criterionId);
                      const delta = p ? s.mean - p.mean : null;
                      return { key: s.configId, label: cfgName(s.configId), value: s.mean, max: 5,
                        sub: `${Math.round(s.passRate * 100)}% pass${delta !== null && Math.abs(delta) > 0.004 ? ` · ${delta > 0 ? "▲" : "▼"}${Math.abs(delta).toFixed(2)}` : ""}` };
                    })} />
                  </div>
                );
              })}
            </div>
          </Section>
        )}

        {outputs.length > 0 && (
          <Section title="Outputs and evaluations" id="r7 · r9">
            <div className="results" style={{ gridTemplateColumns: `minmax(160px, 1fr) repeat(${cfgIds.length}, minmax(240px, 2fr))` }}>
              <div className="rh">Input</div>
              {cfgIds.map((id) => <div key={id} className="rh">{cfgName(id)}</div>)}
              {testInputs.filter((t) => outputs.some((o) => o.inputId === t.id)).map((t) => (
                <Row key={t.id} inputId={t.id} text={t.text} cfgIds={cfgIds} overall={overall} selected={selected} onSelect={setSelected} />
              ))}
            </div>
          </Section>
        )}
        {!outputs.length && !act.busy && (
          <div className="empty">
            <p>Write a prompt, pick test inputs and criteria, then generate. Each output is scored 1–5 per criterion by the judge model; click a score to see its rationale and evidence.</p>
          </div>
        )}
        <HistoryPanel />
      </div>
      {selected && (
        <EvalDetail selected={selected} outputs={outputs} evaluations={evaluations} criteria={criteria}
          onClose={() => setSelected(null)} onSelect={setSelected} />
      )}
    </div>
  );
}

function Row({ inputId, text, cfgIds, overall, selected, onSelect }: {
  inputId: string; text: string; cfgIds: string[]; overall: Map<string, number>;
  selected: Evaluation | null; onSelect: (e: Evaluation) => void;
}) {
  const { outputs, evaluations, criteria } = useStore();
  return (
    <>
      <div className="rc input-cell">{text}</div>
      {cfgIds.map((cid) => (
        <div key={cid} className="rc">
          {outputs.filter((o) => o.inputId === inputId && o.configId === cid).sort((a, b) => a.rep - b.rep).map((o) => {
            const ov = overall.get(o.id);
            return (
              <div key={o.id} className="output">
                <div className="output-head">
                  {ov !== undefined ? <span className="badge" style={{ background: scoreColor(ov) }} title="Mean score (r11)">{ov.toFixed(1)}</span> : <span className="spinner" title="Judging…" />}
                  {o.rep > 0 && <span className="muted small">rep {o.rep + 1}</span>}
                </div>
                <p className="output-text clamp">{o.text}</p>
                <div className="chips">
                  {criteria.map((cr) => {
                    const e = evaluations.find((x) => x.outputId === o.id && x.criterionId === cr.id);
                    if (!e) return null;
                    const sel = selected?.outputId === o.id && selected.criterionId === cr.id;
                    return (
                      <button key={cr.id} className={`chip ${sel ? "sel" : ""}`} onClick={() => onSelect(e)} title={e.rationale}>
                        <span className="dot" style={{ background: scoreColor(e.score) }} />{cr.name} <b>{e.score}</b>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}
