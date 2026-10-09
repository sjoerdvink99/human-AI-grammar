// P6 (evaluate → refine critiques, both by model_2) and P7 (model_1 revisions from the critique).
import { useEffect, useState } from "react";
import { post } from "./api.ts";
import { CandidatePicker, Status, useAsync } from "./common.tsx";
import { SCORE_KEYS, type Doc, type Revision, type Scores, type Selection } from "../../shared/types.ts";

type Critique = {
  sel: Selection; // r13
  scores: Scores; // r14
  raw: string[]; // r15*
  advice: string[] | null; // r16*
};

export function ScoreBars({ scores }: { scores: Scores }) {
  return (
    <div className="scores">
      {SCORE_KEYS.map((k) => (
        <div key={k} className="score-row" title={`${k}: ${scores[k]} / 5`}>
          <span className="score-name">{k}</span>
          <span className="score-track">
            <span className="score-fill" style={{ width: `${(scores[k] / 5) * 100}%` }} />
          </span>
          <span className="score-val">{scores[k]}</span>
        </div>
      ))}
    </div>
  );
}

export function CritiquePanel({
  doc,
  selection,
  onApply,
}: {
  doc: Doc;
  selection: Selection | null;
  onApply: (paragraphId: string, text: string) => void;
}) {
  const [crit, setCrit] = useState<Critique | null>(null);
  const [revisions, setRevisions] = useState<Revision[] | null>(null); // r17*
  const evalJob = useAsync<unknown>();
  const revJob = useAsync<Revision[]>();
  const [phase, setPhase] = useState("");

  useEffect(() => {
    setCrit(null);
    setRevisions(null);
  }, [selection?.paragraphId, selection?.start, selection?.end]);

  async function runCritique() {
    if (!selection) return;
    const sel = selection;
    setRevisions(null);
    await evalJob.run(async () => {
      setPhase("Editor model is evaluating…");
      const ev = await post<{ scores: Scores; critiques: string[] }>("/api/critique", { doc, selection: sel });
      setCrit({ sel, scores: ev.scores, raw: ev.critiques, advice: null });
      setPhase("Editor model is turning critiques into advice…");
      const advice = await post<string[]>("/api/critique/refine", { doc, selection: sel, scores: ev.scores, critiques: ev.critiques });
      setCrit({ sel, scores: ev.scores, raw: ev.critiques, advice });
      return null;
    });
  }

  async function runRevisions() {
    if (!crit?.advice) return;
    const out = await revJob.run(() =>
      post<Revision[]>("/api/critique/revise", { doc, selection: crit.sel, scores: crit.scores, advice: crit.advice }),
    );
    if (out) setRevisions(out);
  }

  if (!selection) return <p className="muted">Select text (or click ¶) to have the editor critique it.</p>;
  return (
    <div>
      <div className="quote">“{selection.text}”</div>
      <button onClick={runCritique} disabled={evalJob.loading}>{crit ? "↻ Critique again" : "🔍 Critique selection"}</button>
      <Status loading={evalJob.loading} error={evalJob.error} label={phase} />
      {crit && (
        <>
          <div className="section-head small muted">Scores <span className="rep">r14</span></div>
          <ScoreBars scores={crit.scores} />
          {crit.advice ? (
            <>
              <div className="section-head small muted">Advice <span className="rep">r16*</span></div>
              <ol className="advice">{crit.advice.map((a, i) => <li key={i}>{a}</li>)}</ol>
            </>
          ) : null}
          <details>
            <summary className="small">Original critique remarks <span className="rep">r15*</span></summary>
            <ul className="small">{crit.raw.map((c, i) => <li key={i}>{c}</li>)}</ul>
          </details>
          {crit.advice && (
            <button className="primary" onClick={runRevisions} disabled={revJob.loading}>
              {revisions ? "↻ Regenerate revisions" : "Generate revisions from advice"}
            </button>
          )}
          <Status loading={revJob.loading} error={revJob.error} label="Writer model is revising…" />
          {revisions && (
            <>
              <div className="section-head small muted">Revisions of paragraph <span className="rep">r17*</span></div>
              <CandidatePicker
                selectionId="r18"
                items={revisions}
                render={(r) => (
                  <>
                    <div>{r.text}</div>
                    <div className="small muted">↳ {r.rationale}</div>
                  </>
                )}
                toText={(r) => r.text}
                onApply={(r, edited) => {
                  onApply(r.paragraphId, edited);
                  setRevisions(null);
                }}
                applyLabel="Replace paragraph"
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
