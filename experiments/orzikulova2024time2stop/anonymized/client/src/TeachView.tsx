// Process 2 (teaching loop) with process 3 (term in context) beside it.
import { useEffect, useRef, useState } from "react";
import { api, type ClientState } from "./api";
import type { Run } from "./App";
import type { ExplanationItem, TeachRound } from "../../server/types";
import type { KwicLine } from "../../server/tools/tool4_tasks";
import { LabelPicker } from "./LabelPicker";

export function TeachView({ state, run, pending }: { state: ClientState; run: Run; pending: string | null }) {
  const round = state.current;
  const poolEmpty = state.pool !== null && state.pool.size === 0;
  const auto = useRef(false);

  // Process 2 starts automatically when a classifier exists and no question is open.
  useEffect(() => {
    if (!round && !pending && !poolEmpty && !auto.current && !state.busy) {
      auto.current = true;
      run("Picking the next document and asking the model for a label", "p2/next").finally(() => (auto.current = false));
    }
  }, [round, pending, poolEmpty, state.busy, run]);

  return (
    <>
      {round ? (
        <Question key={round.instance.id + round.question.classifierVersion} state={state} round={round} run={run} pending={!!pending} />
      ) : (
        <section className="card">
          {poolEmpty ? (
            <p>Every selected document is labeled. Select more documents in step 1 to keep teaching.</p>
          ) : (
            <>
              <p className="muted">{pending ? "Working…" : "No open question."}</p>
              <button disabled={!!pending} onClick={() => run("Picking the next document", "p2/next")}>Get next document</button>
            </>
          )}
        </section>
      )}
      <History rounds={state.rounds} />
    </>
  );
}

function Question({ state, round, run, pending }: { state: ClientState; round: TeachRound; run: Run; pending: boolean }) {
  const { instance, prediction, evaluation, explanation, question } = round;
  const [answer, setAnswer] = useState(""); // r16
  const [rationale, setRationale] = useState<string[]>([]); // r17.rationale
  const [avoid, setAvoid] = useState<string[]>([]); // r17.avoid
  const [note, setNote] = useState(""); // r17.note
  const [term, setTerm] = useState<string | null>(null); // r19
  const [typed, setTyped] = useState("");

  const toggle = (xs: string[], set: (v: string[]) => void, t: string) => set(xs.includes(t) ? xs.filter((x) => x !== t) : [...xs, t]);
  const submit = async () => {
    const s = await run("Saving the label and retraining the classifier", "p2/answer", { label: answer, feedback: { rationale, avoid, note } });
    if (s) run("Picking the next document and asking the model for a label", "p2/next"); // loop back
  };

  return (
    <div className="teach">
      <section className="card question">
        <div className="card-head">
          <h2>Next document <small>{instance.reason}</small></h2>
          <span className="mono muted">{instance.id} · {Object.values(instance.meta).join(" · ")}</span>
        </div>
        <HighlightedText text={instance.text} explanation={explanation} rationale={rationale} onWord={(w) => toggle(rationale, setRationale, w)} />
        <p className="hint">Click words to mark them as the reason for your label.</p>

        <div className="prediction">
          <div>
            <div className="muted">Model suggests</div>
            <div className="pred-label">{prediction}</div>
            <div className="reason">{question.modelReason}</div>
            {evaluation.tie ? (
              <div className="warn">Classifier v{question.classifierVersion} cannot decide on this document — the model chose on its own.</div>
            ) : !evaluation.agreesWithClassifier && (
              <div className="warn">The classifier v{question.classifierVersion} itself scores “{evaluation.classifierTop}” highest.</div>
            )}
          </div>
          <Bars probabilities={evaluation.probabilities} highlight={prediction} />
        </div>

        <h3>Why <small>terms of classifier v{question.classifierVersion} found in the document</small></h3>
        {explanation.length === 0 ? (
          <p className="muted">No classifier terms occur in this document.</p>
        ) : (
          <ul className="explanation">
            {explanation.map((e) => (
              <li key={e.label + e.term} className={e.supports ? "pro" : "con"}>
                <button className={`chip term ${term === e.term ? "on" : ""}`} onClick={() => setTerm(term === e.term ? null : e.term)} title="Show this term in context">
                  {e.term}
                </button>
                <span className="muted">{e.weight > 0 ? "+" : ""}{e.weight.toFixed(1)} → {e.label}</span>
                {state.featureLabels[e.term] && <span className="tag">tagged: {state.featureLabels[e.term]}</span>}
                <span className="bar"><span style={{ width: `${Math.min(100, Math.abs(e.weight) * 20)}%` }} /></span>
                <button className={`chip small ${avoid.includes(e.term) ? "on danger" : ""}`} onClick={() => toggle(avoid, setAvoid, e.term)} title="The classifier should not use this term">
                  ignore
                </button>
              </li>
            ))}
          </ul>
        )}

        <h3>Your label</h3>
        <p className="instruction">{question.prompt}</p>
        <div className="row">
          <LabelPicker options={question.options} value={answer} onChange={setAnswer} suggested={prediction} />
          {!answer && <button onClick={() => setAnswer(prediction)}>Accept “{prediction}”</button>}
        </div>

        <h3>Feedback <small>optional</small></h3>
        <div className="feedback">
          <div>
            <span className="muted">Reason terms:</span>
            {rationale.map((t) => <button key={t} className="chip on" onClick={() => toggle(rationale, setRationale, t)}>{t} ×</button>)}
            <input
              placeholder="add phrase from the text…"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                const t = typed.trim().toLowerCase();
                if (e.key === "Enter" && t && instance.text.toLowerCase().includes(t)) {
                  setRationale([...new Set([...rationale, t])]);
                  setTyped("");
                }
              }}
            />
          </div>
          <div>
            <span className="muted">Ignore terms:</span>
            {avoid.length === 0 && <span className="muted"> none</span>}
            {avoid.map((t) => <button key={t} className="chip on danger" onClick={() => toggle(avoid, setAvoid, t)}>{t} ×</button>)}
          </div>
          <textarea placeholder="Note (kept with the round)" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="row">
          <button className="primary" disabled={!answer || pending} onClick={submit}>Save label &amp; retrain</button>
        </div>
      </section>
      <Kwic term={term} onClose={() => setTerm(null)} />
    </div>
  );
}

/** Process 3: r19 (selected term) -[tool_4 extract]-> r20* (keyword in context). */
function Kwic({ term, onClose }: { term: string | null; onClose: () => void }) {
  const [lines, setLines] = useState<KwicLine[] | null>(null);
  useEffect(() => {
    setLines(null);
    if (term) api<KwicLine[]>(`p3/kwic?term=${encodeURIComponent(term)}`).then(setLines, () => setLines([]));
  }, [term]);
  if (!term) return <aside className="card kwic muted">Click a term under “Why” to see it in context across your selection.</aside>;
  return (
    <aside className="card kwic">
      <div className="card-head">
        <h3>“{term}” in context <small>{lines?.length ?? "…"} documents</small></h3>
        <button className="ghost" onClick={onClose}>×</button>
      </div>
      <ul>
        {lines?.map((l) => (
          <li key={l.id}>
            <span className="left">{l.left}</span>
            <mark>{l.match}</mark>
            <span>{l.right}</span>
            {l.label && <span className="tag">{l.label}</span>}
          </li>
        ))}
      </ul>
    </aside>
  );
}

function HighlightedText({ text, explanation, rationale, onWord }: { text: string; explanation: ExplanationItem[]; rationale: string[]; onWord: (w: string) => void }) {
  const lower = text.toLowerCase();
  const marks: ("pro" | "con" | undefined)[] = new Array(text.length).fill(undefined);
  for (const e of explanation) {
    const re = new RegExp(`(^|[^a-z0-9])(${e.term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?=$|[^a-z0-9])`, "g");
    for (const m of lower.matchAll(re)) {
      const s = m.index! + m[1].length;
      for (let i = s; i < s + m[2].length; i++) marks[i] ??= e.supports ? "pro" : "con";
    }
  }
  const parts = text.split(/([A-Za-z0-9][A-Za-z0-9'\-]*)/);
  let pos = 0;
  return (
    <p className="doc-text">
      {parts.map((p, i) => {
        const start = pos;
        pos += p.length;
        if (i % 2 === 0) return <span key={i}>{p}</span>;
        const w = p.toLowerCase();
        return (
          <span key={i} className={`w ${marks[start] ?? ""} ${rationale.includes(w) ? "why" : ""}`} onClick={() => onWord(w)}>
            {p}
          </span>
        );
      })}
    </p>
  );
}

/** r13 (evaluation numeric) as bars. */
function Bars({ probabilities, highlight }: { probabilities: Record<string, number>; highlight: string }) {
  const rows = Object.entries(probabilities).sort((a, b) => b[1] - a[1]);
  return (
    <div className="bars" title="Classifier probabilities from executing the rules">
      {rows.map(([label, p]) => (
        <div key={label} className={label === highlight ? "hl" : ""}>
          <span className="bl">{label}</span>
          <span className="bar"><span style={{ width: `${p * 100}%` }} /></span>
          <span className="bv">{Math.round(p * 100)}%</span>
        </div>
      ))}
    </div>
  );
}

function History({ rounds }: { rounds: TeachRound[] }) {
  if (rounds.length === 0) return null;
  return (
    <section className="card">
      <h3>Taught so far <small>{rounds.length} rounds</small></h3>
      <table>
        <thead><tr><th>doc</th><th>model</th><th>you</th><th>outcome</th><th>feedback</th></tr></thead>
        <tbody>
          {[...rounds].reverse().map((r, i) => (
            <tr key={i}>
              <td title={r.instance.text}>{r.instance.text.slice(0, 70)}{r.instance.text.length > 70 ? "…" : ""}</td>
              <td>{r.prediction}</td>
              <td><b>{r.answer}</b></td>
              <td><span className={`badge ${r.outcome}`}>{r.outcome?.replace("_", " ")}</span></td>
              <td className="muted">
                {r.feedback?.rationale.length ? `+ ${r.feedback.rationale.join(", ")} ` : ""}
                {r.feedback?.avoid.length ? `− ${r.feedback.avoid.join(", ")} ` : ""}
                {r.feedback?.note && <i>“{r.feedback.note}”</i>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
