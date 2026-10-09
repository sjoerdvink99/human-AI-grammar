// Process 9: human selects (input, output) samples r25, grades them r26, the judge grades the same r27→r28,
// and agreement r29 is computed.
import { useMemo, useState } from "react";
import { useStore } from "../store";
import { runAlignJudge } from "../pipelines";
import { agreement, gradeKey, PASS_THRESHOLD, sampleAlignItems } from "../../shared/tools";
import { BarChart } from "./charts";
import { ErrorNote, ProgressBar, Section, useAction } from "./common";

export function ValidateView() {
  const { outputs, testInputs, dataset, criteria, alignItems, humanGrades, alignJudge, progress, set } = useStore();
  const [n, setN] = useState(6);
  const act = useAction();
  const agr = useMemo(() => agreement(humanGrades, alignJudge, criteria), [humanGrades, alignJudge, criteria]);
  const graded = alignItems.filter((a) => criteria.every((c) => humanGrades[gradeKey(a.id, c.id)])).length;
  const judgeOf = (id: string, cid: string) => alignJudge.find((e) => e.outputId === id && e.criterionId === cid);

  return (
    <div className="single">
      <Section title="Validate the judge against your own grades" id="r25 · r26 · r29">
        <p className="hint">Select workbench outputs, grade each one pass/fail per criterion, then let the judge grade the same items. Agreement shows whether the judge can be trusted for each criterion (judge pass = score ≥ {PASS_THRESHOLD}).</p>
        <div className="row">
          <label>Sample size <input type="number" min={1} max={50} value={n} onChange={(e) => setN(Math.max(1, +e.target.value || 1))} /></label>
          <button disabled={!outputs.length} onClick={() => set({ alignItems: sampleAlignItems(outputs, [...testInputs, ...dataset], n, Date.now() % 100000), humanGrades: {}, alignJudge: [] })}>Sample from workbench outputs</button>
          {!outputs.length && <span className="muted small">Run the workbench first.</span>}
          <span className="muted small">{graded}/{alignItems.length} fully graded</span>
          <button className="primary" disabled={!alignItems.length || act.busy} onClick={() => act.run(runAlignJudge)}>{act.busy ? "Judging…" : "Run judge on these items"}</button>
        </div>
        <ProgressBar p={progress.align} />
        <ErrorNote error={act.error} />
      </Section>

      {alignJudge.length > 0 && (
        <Section title="Agreement per criterion" id="r29">
          <BarChart format={(v) => `${Math.round(v * 100)}%`} bars={agr.map((a) => ({
            key: a.criterionId, label: criteria.find((c) => c.id === a.criterionId)?.name ?? a.criterionId,
            value: a.agreement, max: 1, sub: `κ=${a.kappa === null ? "n/a" : a.kappa.toFixed(2)} · n=${a.n}`,
          }))} />
        </Section>
      )}

      <div className="align-list">
        {alignItems.map((a) => (
          <div key={a.id} className="panel align-item">
            <p className="muted small">Input</p><p>{a.input}</p>
            <p className="muted small">Output</p><p className="output-text">{a.output}</p>
            <table className="mini">
              <thead><tr><th>Criterion</th><th>Your grade</th><th>Judge</th></tr></thead>
              <tbody>
                {criteria.map((c) => {
                  const g = humanGrades[gradeKey(a.id, c.id)];
                  const j = judgeOf(a.id, c.id);
                  const jp = j ? j.score >= PASS_THRESHOLD : null;
                  return (
                    <tr key={c.id} className={g && jp !== null && (g === "pass") !== jp ? "disagree" : ""}>
                      <td title={c.description}>{c.name}</td>
                      <td>
                        <div className="seg">
                          {(["pass", "fail"] as const).map((v) => (
                            <button key={v} className={g === v ? `on ${v}` : ""} onClick={() => set({ humanGrades: { ...humanGrades, [gradeKey(a.id, c.id)]: v } })}>{v === "pass" ? "✓ pass" : "✗ fail"}</button>
                          ))}
                        </div>
                      </td>
                      <td title={j?.rationale}>{j ? `${jp ? "pass" : "fail"} (${j.score})` : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  );
}
