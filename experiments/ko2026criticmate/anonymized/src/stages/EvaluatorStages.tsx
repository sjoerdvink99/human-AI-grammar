// model_2 (evaluator) part of the process after the criteria loop: steps 14–19.
import { runOp } from "../api";
import { ModelStep } from "../components/ModelStep";
import { RecordEditor } from "../components/RecordEditor";
import { clearFrom } from "../state";
import { meanByDraft } from "../../shared/integrity";
import type { FinalScore, GroundingCheck, Revision, Score, Session } from "../../shared/schemas";
import type { StageProps } from "./types";

const ctx = (s: Session) => ({
  imageId: s.imageId, task: s.task, insights: s.insights, drafts: s.drafts.filter((d) => d.text.trim()), criteria: s.criteria,
});

function ScoreMatrix<T extends Score | FinalScore>({
  scores, rows, criteria, onChange,
}: {
  scores: T[];
  rows: { id: string; title: string; text?: string }[];
  criteria: Session["criteria"];
  onChange: (s: T[]) => void;
}) {
  const means = meanByDraft(scores);
  const upd = (d: string, c: string, patch: Partial<Score>) =>
    onChange(scores.map((x) => (x.draft_id === d && x.criterion_id === c ? { ...x, ...patch } : x)));
  return (
    <div className="table-wrap">
      <table className="matrix">
        <thead>
          <tr>
            <th>Draft</th>
            {criteria.map((c) => <th key={c.id} title={c.description}>{c.name}</th>)}
            <th>Mean</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.id}>
              <td className="draft-cell">
                <span className="pill">{d.id}</span> <b>{d.title}</b>
                {d.text && <p className="draft-text">{d.text}</p>}
              </td>
              {criteria.map((c) => {
                const sc = scores.find((x) => x.draft_id === d.id && x.criterion_id === c.id);
                if (!sc) return <td key={c.id} className="ro">—</td>;
                return (
                  <td key={c.id} className={`cell s${sc.score}`}>
                    <div className="score-buttons">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button key={n} className={n === sc.score ? "on" : ""} onClick={() => upd(d.id, c.id, { score: n })}>{n}</button>
                      ))}
                    </div>
                    <textarea rows={3} value={sc.rationale} onChange={(e) => upd(d.id, c.id, { rationale: e.target.value })} />
                  </td>
                );
              })}
              <td className="mean">
                <div className="bar"><div style={{ width: `${((means[d.id] ?? 0) / 5) * 100}%` }} /></div>
                {means[d.id]?.toFixed(1) ?? "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// step 14: [human modify] r11 ; step 15: [model_2 evaluate]~ → r12
export function ScoresStage({ s, set, goTo }: StageProps) {
  return (
    <section>
      <h2>Scores <span className="rep">r11 · evaluation record*</span></h2>
      <p className="hint">Adjust any score or rationale you disagree with. Hover a criterion for its definition.</p>
      <ScoreMatrix scores={s.scores} rows={s.drafts} criteria={s.criteria} onChange={(scores) => set((x) => ({ ...x, scores }))} />
      <ModelStep
        label="Check grounding"
        op="[model_2 evaluate]"
        generative
        hasResult={s.groundingChecks.length > 0}
        run={async () => {
          const groundingChecks = await runOp<GroundingCheck>("check-grounding", { ...ctx(s), scores: s.scores });
          set((x) => ({ ...clearFrom(x, 7), groundingChecks }));
          goTo(7);
        }}
      />
    </section>
  );
}

const VERDICT_COLOR: Record<string, string> = { supported: "#e8f5ec", unsupported: "#fdeaea", uncertain: "#fff6e0" };

// step 16: [human modify] r12 ; step 17: [model_2 compose]~ → r13 ; step 18: [model_2 generate]~ → r14 (automatic)
export function GroundingStage({ s, set, goTo }: StageProps) {
  const counts = (v: string) => s.groundingChecks.filter((g) => g.verdict === v).length;
  return (
    <section>
      <h2>Grounding checks <span className="rep">r12 · evaluation record*</span></h2>
      <p className="hint">
        {counts("supported")} supported · {counts("unsupported")} unsupported · {counts("uncertain")} uncertain.
        Override verdicts you disagree with; revisions will fix unsupported claims.
      </p>
      <RecordEditor<GroundingCheck>
        rows={s.groundingChecks}
        columns={[
          { key: "draft_id", label: "Draft", type: "readonly", width: "60px" },
          { key: "claim", label: "Claim", type: "textarea" },
          { key: "verdict", label: "Verdict", type: "select", options: ["supported", "unsupported", "uncertain"], width: "130px" },
          { key: "note", label: "Note", type: "textarea" },
        ]}
        rowStyle={(g) => ({ background: VERDICT_COLOR[g.verdict] })}
        onChange={(groundingChecks) => set((x) => ({ ...x, groundingChecks }))}
      />
      <ModelStep
        label="Compose revisions & final report"
        op="[model_2 compose] → [model_2 generate]"
        generative
        hasResult={s.finalReport.length > 0}
        run={async () => {
          const payload = { ...ctx(s), scores: s.scores, groundingChecks: s.groundingChecks };
          const revisions = await runOp<Revision>("compose-revisions", payload);
          set((x) => ({ ...clearFrom(x, 8), revisions }));
          const finalReport = await runOp<FinalScore>("final-report", { ...payload, revisions });
          set((x) => ({ ...x, revisions, finalReport }));
          goTo(8);
        }}
      />
      {s.revisions.length > 0 && s.finalReport.length === 0 && (
        <ModelStep
          label="Retry final report"
          op="[model_2 generate]"
          generative
          hasResult={false}
          run={async () => {
            const finalReport = await runOp<FinalScore>("final-report", {
              ...ctx(s), scores: s.scores, groundingChecks: s.groundingChecks, revisions: s.revisions,
            });
            set((x) => ({ ...x, finalReport }));
            goTo(8);
          }}
        />
      )}
    </section>
  );
}

// step 19: [human modify] r14_1 → r14_2
export function FinalStage({ s, set }: StageProps) {
  const rows = [...new Map(s.finalReport.map((f) => [f.draft_id, { id: f.draft_id, title: f.draft_title }])).values()];
  const criteria = s.criteria.filter((c) => s.finalReport.some((f) => f.criterion_id === c.id));
  const download = (name: string, data: unknown) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    a.download = name;
    a.click();
  };
  return (
    <section>
      <h2>Final report <span className="rep">r14 · evaluation record*</span></h2>
      <p className="hint">Scorecard for the revised drafts (r13). Edit it until it reflects your judgement, then export.</p>
      <ScoreMatrix scores={s.finalReport} rows={rows} criteria={criteria} onChange={(finalReport) => set((x) => ({ ...x, finalReport }))} />
      <div className="model-step">
        <button className="primary" onClick={() => download("final-report.json", s.finalReport)}>Export final report (r14)</button>
        <button className="secondary" onClick={() => download("session.json", s)}>Export full session</button>
      </div>
    </section>
  );
}
