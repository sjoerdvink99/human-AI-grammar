import { useEffect, useState } from "react";
import { api } from "../api";
import type { ViewProps } from "../App";

/** Process 4: r10 → [tool_2 compose] → r14 → [model_3 generate]~ → r15 → [tool_2 decompose] → r16 → [human select] → r17 */
export default function DescribeView({ state, run, busy, go }: ViewProps) {
  const c = state.concept;
  const [kept, setKept] = useState<Set<string>>(new Set(c?.keptPhrases ?? []));
  const [generating, setGenerating] = useState(false);
  useEffect(() => setKept(new Set(c?.keptPhrases ?? [])), [c?.keptPhrases, c?.phrases]);
  if (!c) return <p className="muted">Name a concept in the Discover step first.</p>;

  const generate = () => {
    setGenerating(true);
    run(() => api.post("/api/phrases/generate")).finally(() => setGenerating(false));
  };
  const toggle = (p: string) => setKept((s) => {
    const n = new Set(s);
    n.has(p) ? n.delete(p) : n.add(p);
    return n;
  });

  return (
    <section>
      <h2>Describe “{c.name}”</h2>
      <p className="muted">
        <b>model_3</b> writes descriptive phrases for the concept. Keep the ones that describe what you mean (r17); they shape
        the classifier's text prior in the Train step.
      </p>
      <div className="row">
        <button className="primary" onClick={generate} disabled={busy}>
          {generating ? "Generating…" : c.phrases ? "Regenerate" : "Generate phrases"}
        </button>
      </div>
      {c.phrasePrompt && (
        <details>
          <summary className="small muted">Prompt sent to model_3 (r14) and raw output (r15)</summary>
          <pre>{c.phrasePrompt}</pre>
          <pre>{c.phrasesRaw}</pre>
        </details>
      )}
      {generating && <p className="muted"><span className="spinner" /> model_3 is generating…</p>}
      {c.phrases && !generating && (
        <>
          <h3>Phrases (r16) — select the ones to keep</h3>
          <div className="row small">
            <button className="ghost" onClick={() => setKept(new Set(c.phrases))}>all</button>
            <button className="ghost" onClick={() => setKept(new Set())}>none</button>
          </div>
          <ul className="phrases">
            {c.phrases.map((p) => (
              <li key={p} className={kept.has(p) ? "kept" : ""} onClick={() => toggle(p)}>
                <input type="checkbox" readOnly checked={kept.has(p)} /> {p}
              </li>
            ))}
          </ul>
          <div className="row">
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const s = await api.post("/api/phrases/keep", { kept: [...kept] });
                  go("collect");
                  return s;
                })
              }
            >
              Keep {kept.size} phrase{kept.size === 1 ? "" : "s"} →
            </button>
          </div>
        </>
      )}
    </section>
  );
}
