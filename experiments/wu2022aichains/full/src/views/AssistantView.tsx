// Processes 8 and 9 — Expand ambiguous shorthand / Autocomplete a phrase.
// [model assign] labels entered_text as shorthand or phrase; shorthand → [model expand]~ → expansion_options*,
// phrase → [model generate]~ → completions*; the human selects one. An expansion goes back into entered_text
// where the user can add more shorthand (the loop) until the text is a phrase.
import { useState } from "react";
import { callStep } from "../chain/engine";
import { ASSISTANT_PROMPTS } from "../chain/presets";

type Label = "shorthand" | "phrase";
interface Round {
  entered_text: string;
  label: Label;
  options: string[];
  chosen?: string;
}

export function AssistantView() {
  const [enteredText, setEnteredText] = useState("mtg w/ prof tmrw 3pm re thesis drft");
  const [rounds, setRounds] = useState<Round[]>([]);
  const [phase, setPhase] = useState<"idle" | "assigning" | "generating">("idle");
  const [error, setError] = useState<string | null>(null);
  const [completed, setCompleted] = useState<string | null>(null);

  const current = rounds[rounds.length - 1];
  const awaitingChoice = current && !current.chosen;

  async function assist() {
    const text = enteredText.trim();
    if (!text) return;
    setError(null);
    setCompleted(null);
    try {
      setPhase("assigning");
      const { output: label } = await callStep({
        op: "assign", prompt: ASSISTANT_PROMPTS.assign, inputs: { entered_text: text },
        outputKind: "label", labels: ["shorthand", "phrase"],
      });
      setRounds((r) => [...r, { entered_text: text, label: label as Label, options: [] }]);
      setPhase("generating");
      const isShort = label === "shorthand";
      const { output } = await callStep({
        op: isShort ? "expand" : "generate",
        prompt: isShort ? ASSISTANT_PROMPTS.expand : ASSISTANT_PROMPTS.complete,
        inputs: { entered_text: text }, outputKind: "list",
      });
      const opts = (output as string[]).slice(0, 6);
      setRounds((r) => r.map((x, i) => (i === r.length - 1 ? { ...x, options: opts } : x)));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setRounds((r) => (r.length && !r[r.length - 1].options.length ? r.slice(0, -1) : r));
    } finally {
      setPhase("idle");
    }
  }

  function choose(opt: string) {
    setRounds((r) => r.map((x, i) => (i === r.length - 1 ? { ...x, chosen: opt } : x)));
    if (current.label === "shorthand") {
      // expanded_text_1 → back to entered_text_1: editable, user can add more shorthand and assist again
      setEnteredText(opt);
    } else {
      setCompleted(opt); // completed_sentence_1
    }
  }

  return (
    <div className="assistant">
      <p className="muted">
        Type shorthand or the start of a phrase. The model first labels the text, then either expands shorthand or completes the phrase.
        After choosing an expansion you can keep typing more shorthand and assist again.
      </p>
      <div className="entry">
        <label>Entered text <code className="ident">entered_text</code></label>
        <textarea rows={3} value={enteredText} onChange={(e) => setEnteredText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) assist(); }} />
        <div className="row">
          <button className="primary" onClick={assist} disabled={phase !== "idle" || !enteredText.trim()}>Assist ⌘↵</button>
          {phase === "assigning" && <span className="muted"><span className="spinner" /> labelling text…</span>}
          {phase === "generating" && <span className="muted"><span className="spinner" /> {current?.label === "shorthand" ? "expanding shorthand…" : "completing phrase…"}</span>}
          <span className="spacer" />
          {rounds.length > 0 && <button onClick={() => { setRounds([]); setCompleted(null); }}>Clear history</button>}
        </div>
        {error && <div className="error">⚠ {error} <button onClick={assist}>Retry</button></div>}
      </div>

      {awaitingChoice && current.options.length > 0 && (
        <div className="options">
          <div className="opt-head">
            <span className={`badge label-${current.label}`}>{current.label}</span>
            {current.label === "shorthand" ? "Choose an expansion" : "Choose a completion"}
            <span className="spacer" />
            <button onClick={assist} disabled={phase !== "idle"}>Regenerate</button>
          </div>
          {current.options.map((o, i) => <button key={i} className="option" onClick={() => choose(o)}>{o}</button>)}
        </div>
      )}

      {current?.chosen && current.label === "shorthand" && (
        <p className="hint">Expansion placed in the text box. Edit it, add more shorthand, and press Assist again — or keep it as is.</p>
      )}

      {completed && (
        <div className="completed">
          <div className="cmp-label">Completed sentence <code className="ident">completed_sentence</code></div>
          <p className="prose">{completed}</p>
          <button onClick={() => navigator.clipboard?.writeText(completed)}>Copy</button>
        </div>
      )}

      {rounds.length > 0 && (
        <div className="history">
          <h3>Rounds</h3>
          <ol>
            {rounds.map((r, i) => (
              <li key={i}>
                <span className={`badge label-${r.label}`}>{r.label}</span> <q>{r.entered_text}</q>
                {r.chosen ? <> → <q>{r.chosen}</q></> : r.options.length ? <em> (choosing…)</em> : null}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
