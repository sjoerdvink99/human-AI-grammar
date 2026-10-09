// Stage 2 — P1.3 human specify (r5), P1.4 model_2 generate (r6), P1.5 model_2 select (r7), P1.6 human select (r8).
// Process 2 — human specify (r27), model_2 generate (r28_1), model_2 select (r28_2), human select (r8_2).
import { useState } from "react";
import { post } from "../api.ts";
import { Panel, Status, useTask } from "../components.tsx";
import { FORMATS, TONES, type Brief, type Concept } from "../../shared/schemas.ts";
import type { StepProps } from "../state.ts";

export function ConceptCard({ c, chosen, onPick }: { c: Concept; chosen?: boolean; onPick?: () => void }) {
  return (
    <div className={`card ${chosen ? "chosen" : ""}`}>
      <div className="swatches">{c.palette.map((p) => <span key={p} style={{ background: p }} title={p} />)}</div>
      <h4>{c.title}</h4>
      <p className="msg">{c.keyMessage}</p>
      <p className="small">{c.visualDirection}</p>
      <p className="small"><b>Mood:</b> {c.mood}</p>
      {c.rationale && <p className="small why">Why: {c.rationale}</p>}
      {onPick && <button className={chosen ? "" : "primary"} onClick={onPick}>{chosen ? "Chosen" : "Choose"}</button>}
    </div>
  );
}

export function ConceptStep({ s, patch, next }: StepProps) {
  const task = useTask();
  const b = s.brief;
  const setBrief = (p: Partial<Brief>) => patch({ brief: { ...b, ...p } });
  const [revising, setRevising] = useState(false);
  const [revised, setRevised] = useState<{ all: Concept[]; shortlist: Concept[] }>();
  const validBrief = b.productName.trim() && b.productDescription.trim();

  async function generate() {
    await task.run("model_2 is generating concepts…", async () => {
      const { concepts } = await post<{ concepts: Concept[] }>("/api/concepts/generate", { productCutout: s.productCutout!.url, brief: b });
      patch({ concepts, shortlist: undefined });
      task.setBusy("model_2 is shortlisting the strongest concepts…");
      const { shortlist } = await post<{ shortlist: Concept[] }>("/api/concepts/shortlist", { productCutout: s.productCutout!.url, brief: b, concepts });
      patch({ concepts, shortlist });
    });
  }

  async function revise() {
    await task.run("model_2 is generating revised concepts…", async () => {
      const body = { productCutout: s.productCutout!.url, brief: b, currentConcept: s.concept, feedback: s.conceptFeedback };
      const { concepts } = await post<{ concepts: Concept[] }>("/api/concepts/generate", body);
      task.setBusy("model_2 is shortlisting revisions…");
      const { shortlist } = await post<{ shortlist: Concept[] }>("/api/concepts/shortlist", { ...body, concepts });
      setRevised({ all: concepts, shortlist });
    });
  }

  function choose(c: Concept) {
    patch({ concept: c, conceptVersions: [...s.conceptVersions, c] });
  }

  if (!s.productCutout) return <p className="hint">Extract the product first.</p>;

  return (
    <div className="grid2 wide-right">
      <Panel title="Campaign brief" tag="r5">
        <label>Product name<input value={b.productName} onChange={(e) => setBrief({ productName: e.target.value })} /></label>
        <label>Description<textarea rows={4} value={b.productDescription} onChange={(e) => setBrief({ productDescription: e.target.value })} /></label>
        <label>Audience<input value={b.audience} onChange={(e) => setBrief({ audience: e.target.value })} /></label>
        <label>Goal<input value={b.goal} placeholder="e.g. launch, seasonal sale" onChange={(e) => setBrief({ goal: e.target.value })} /></label>
        <div className="field" role="group" aria-label="Tone">Tone
          <div className="seg">{TONES.map((t) => <button key={t} className={b.tone === t ? "on" : ""} onClick={() => setBrief({ tone: t })}>{t}</button>)}</div>
        </div>
        <div className="field" role="group" aria-label="Format">Format
          <div className="seg">{FORMATS.map((f) => <button key={f} className={b.format === f ? "on" : ""} onClick={() => setBrief({ format: f })}>{f}</button>)}</div>
        </div>
        <div className="row">
          <button className="primary" disabled={!validBrief || !!task.busy} onClick={generate}>{s.shortlist ? "Regenerate concepts" : "Generate concepts"}</button>
        </div>
        <Status {...task} />
        <div className="checker small"><img src={s.productCutout.url} alt="product" /></div>
      </Panel>

      <div className="stack">
        {s.shortlist && (
          <Panel title="Shortlisted concepts" tag="r7 → r8">
            <div className="cards">
              {s.shortlist.map((c, i) => <ConceptCard key={i} c={c} chosen={s.concept === c} onPick={() => choose(c)} />)}
            </div>
            {s.concepts && (
              <details><summary>All {s.concepts.length} generated concepts (r6)</summary>
                <ul className="small">{s.concepts.map((c, i) => <li key={i}><b>{c.title}</b> — {c.keyMessage}</li>)}</ul>
              </details>
            )}
          </Panel>
        )}

        {s.concept && (
          <Panel title="Chosen concept" tag={`r8_${s.conceptVersions.length}`}>
            <ConceptCard c={s.concept} />
            <div className="row">
              <button onClick={() => setRevising(!revising)}>{revising ? "Close revision" : "Revise concept…"}</button>
              <button className="primary" onClick={next}>Continue to copy →</button>
            </div>
            {revising && (
              <div className="subpanel">
                <h5>Revise with feedback <span className="tag">Process 2 · r27</span></h5>
                <label>Feedback<textarea rows={2} value={s.conceptFeedback.feedback} onChange={(e) => patch({ conceptFeedback: { ...s.conceptFeedback, feedback: e.target.value } })} /></label>
                <label>Keep<input value={s.conceptFeedback.keep} onChange={(e) => patch({ conceptFeedback: { ...s.conceptFeedback, keep: e.target.value } })} /></label>
                <label>Change<input value={s.conceptFeedback.change} onChange={(e) => patch({ conceptFeedback: { ...s.conceptFeedback, change: e.target.value } })} /></label>
                <button className="primary" disabled={!s.conceptFeedback.feedback.trim() || !!task.busy} onClick={revise}>Generate revisions</button>
                {revised && (
                  <>
                    <div className="cards">
                      {revised.shortlist.map((c, i) => <ConceptCard key={i} c={c} onPick={() => { choose(c); setRevised(undefined); setRevising(false); }} />)}
                    </div>
                    <p className="hint">{revised.all.length} revisions generated (r28_1), {revised.shortlist.length} shortlisted (r28_2).</p>
                  </>
                )}
              </div>
            )}
            {s.conceptVersions.length > 1 && (
              <details><summary>Concept history ({s.conceptVersions.length} versions)</summary>
                {s.conceptVersions.map((c, i) => (
                  <div key={i} className="row small">r8_{i + 1}: <b>{c.title}</b>
                    {c !== s.concept && <button onClick={() => patch({ concept: c })}>Revert</button>}</div>
                ))}
              </details>
            )}
          </Panel>
        )}
      </div>
    </div>
  );
}
