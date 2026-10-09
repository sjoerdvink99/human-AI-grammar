// Stage 3 — P1.7 human specify (r9), P1.8 model_2 generate (r10), P1.9 model_3 translate (r11),
// P1.10 tool_1 select (r12), P1.11 model_2 extract (r13), P1.12 model_2 expand (r14), P1.13 human select (r15 + r16).
// Process 3 — human modify (r16_2 + r9_2), model_2 modify → back to r16/r9 (loop, rounds kept).
import { useState } from "react";
import { post } from "../api.ts";
import { Panel, Status, useTask } from "../components.tsx";
import { TONES, type CopyRequest } from "../../shared/schemas.ts";
import type { StepProps } from "../state.ts";
import { ConceptCard } from "./ConceptStep.tsx";

function CopyRequestForm({ value, onChange }: { value: CopyRequest; onChange: (v: CopyRequest) => void }) {
  const set = (p: Partial<CopyRequest>) => onChange({ ...value, ...p });
  return (
    <>
      <label>Language<input value={value.language} onChange={(e) => set({ language: e.target.value })} /></label>
      <div className="field" role="group" aria-label="Tone">Tone<div className="seg">{TONES.map((t) => <button key={t} className={value.tone === t ? "on" : ""} onClick={() => set({ tone: t })}>{t}</button>)}</div></div>
      <label>Max headline words: {value.maxHeadlineWords}
        <input type="range" min={2} max={15} value={value.maxHeadlineWords} onChange={(e) => set({ maxHeadlineWords: Number(e.target.value) })} /></label>
      <label>Must include<input value={value.mustInclude} placeholder="e.g. brand name, price" onChange={(e) => set({ mustInclude: e.target.value })} /></label>
      <label>Avoid (comma separated)<input value={value.avoid} onChange={(e) => set({ avoid: e.target.value })} /></label>
    </>
  );
}

export function CopyStep({ s, patch, next }: StepProps) {
  const task = useTask();
  const [pickHeadline, setPickHeadline] = useState<string>();
  const [pickLines, setPickLines] = useState<string[]>([]);
  const [draftLines, setDraftLines] = useState<string[]>();       // r16_2 being edited
  const [draftRequest, setDraftRequest] = useState<CopyRequest>(); // r9_2 being edited

  if (!s.concept) return <p className="hint">Choose a concept first.</p>;
  const ctx = { brief: s.brief, concept: s.concept, copyRequest: s.copyRequest };

  async function runPipeline() {
    patch({ headlines: undefined, headlineScores: undefined, topHeadlines: undefined, keywords: undefined, supportCopy: undefined });
    setPickHeadline(undefined); setPickLines([]);
    await task.run("model_2 is writing headlines…", async () => {
      const { headlines } = await post<{ headlines: string[] }>("/api/copy/headlines", ctx);
      if (!headlines.length) throw new Error("No headline met the requirements; loosen them and retry.");
      patch({ headlines });
      task.setBusy("model_3 is scoring headlines…");
      const { scores } = await post<{ scores: number[] }>("/api/copy/score", { ...ctx, headlines });
      patch({ headlines, headlineScores: scores });
      const { topHeadlines } = await post<{ topHeadlines: string[] }>("/api/copy/select-top", { headlines, scores });
      patch({ headlines, headlineScores: scores, topHeadlines });
      task.setBusy("model_2 is extracting keywords…");
      const { keywords } = await post<{ keywords: string[] }>("/api/copy/keywords", { ...ctx, topHeadlines });
      patch({ headlines, headlineScores: scores, topHeadlines, keywords });
      task.setBusy("model_2 is expanding keywords into supporting copy…");
      const { lines } = await post<{ lines: string[] }>("/api/copy/expand", { ...ctx, topHeadlines, keywords });
      patch({ headlines, headlineScores: scores, topHeadlines, keywords, supportCopy: lines });
    });
  }

  function confirmSelection() {
    if (!pickHeadline || !pickLines.length) return;
    patch({ headline: pickHeadline, copyLines: pickLines, copyRounds: [{ copyLines: pickLines, copyRequest: s.copyRequest, source: "selected" }], layoutModel: undefined, layout: undefined });
  }

  async function polish() {
    if (!draftLines || !draftRequest || !s.headline) return;
    const lines = draftLines.map((l) => l.trim()).filter(Boolean);
    await task.run("model_2 is polishing your edits…", async () => {
      const r = await post<{ lines: string[] }>("/api/copy/polish", { headline: s.headline, copyLines: lines, copyRequest: draftRequest });
      patch({
        copyLines: r.lines, copyRequest: draftRequest,
        copyRounds: [...s.copyRounds, { copyLines: lines, copyRequest: draftRequest, source: "edited" }, { copyLines: r.lines, copyRequest: draftRequest, source: "polished" }],
        layoutModel: undefined, layout: undefined,
      });
      setDraftLines(undefined); setDraftRequest(undefined);
    });
  }

  const maxScore = Math.max(1e-6, ...(s.headlineScores ?? [0]));

  return (
    <div className="grid2 wide-right">
      <div className="stack">
        <Panel title="Copy requirements" tag="r9">
          <CopyRequestForm value={s.copyRequest} onChange={(copyRequest) => patch({ copyRequest })} />
          <button className="primary" disabled={!!task.busy} onClick={runPipeline}>{s.supportCopy ? "Rewrite copy" : "Write copy"}</button>
          <Status {...task} />
        </Panel>
        <Panel title="Concept" tag="r8"><ConceptCard c={s.concept} /></Panel>
      </div>

      <div className="stack">
        {s.headlines && (
          <Panel title="Headline candidates & scores" tag="r10 · r11 → r12">
            <ul className="scores">
              {s.headlines.map((h, i) => {
                const sc = s.headlineScores?.[i];
                const top = s.topHeadlines?.includes(h.trim());
                return (
                  <li key={i} className={top ? "top" : ""}>
                    <span className="bar"><span style={{ width: sc === undefined ? 0 : `${(sc / maxScore) * 100}%` }} /></span>
                    <span className="val">{sc === undefined ? "…" : sc.toFixed(2)}</span>
                    <span>{h}</span>
                  </li>
                );
              })}
            </ul>
            <p className="hint">Highlighted: top distinct headlines kept by tool_1 (score rank + near-duplicate removal).</p>
          </Panel>
        )}
        {s.keywords && <Panel title="Keywords" tag="r13"><div className="chips">{s.keywords.map((k) => <span key={k} className="chip">{k}</span>)}</div></Panel>}
        {s.topHeadlines && s.supportCopy && (
          <Panel title="Pick a headline and supporting lines" tag="r12 · r14 → r15 · r16">
            <h5>Headline (pick one)</h5>
            {s.topHeadlines.map((h) => (
              <label key={h} className="pick"><input type="radio" checked={pickHeadline === h} onChange={() => setPickHeadline(h)} /> <b>{h}</b></label>
            ))}
            <h5>Supporting lines (pick 1–4)</h5>
            {s.supportCopy.map((l) => (
              <label key={l} className="pick"><input type="checkbox" checked={pickLines.includes(l)}
                onChange={(e) => setPickLines(e.target.checked ? [...pickLines, l].slice(0, 4) : pickLines.filter((x) => x !== l))} /> {l}</label>
            ))}
            <button className="primary" disabled={!pickHeadline || !pickLines.length} onClick={confirmSelection}>Use this copy</button>
          </Panel>
        )}

        {s.headline && s.copyLines && (
          <Panel title="Selected copy" tag={`r15 · r16 (round ${s.copyRounds.length})`}>
            <h3 className="headline">{s.headline}</h3>
            {draftLines && draftRequest ? (
              <div className="subpanel">
                <h5>Edit lines and requirements <span className="tag">Process 3 · r16_2 · r9_2</span></h5>
                {draftLines.map((l, i) => (
                  <div className="row" key={i}>
                    <textarea rows={2} value={l} onChange={(e) => setDraftLines(draftLines.map((x, j) => (j === i ? e.target.value : x)))} />
                    <button onClick={() => setDraftLines(draftLines.filter((_, j) => j !== i))}>✕</button>
                  </div>
                ))}
                <button onClick={() => setDraftLines([...draftLines, ""])}>+ Add line</button>
                <CopyRequestForm value={draftRequest} onChange={setDraftRequest} />
                <div className="row">
                  <button onClick={() => { setDraftLines(undefined); setDraftRequest(undefined); }}>Cancel</button>
                  <button className="primary" disabled={!!task.busy || !draftLines.some((l) => l.trim())} onClick={polish}>Polish with model</button>
                </div>
                <Status {...task} />
              </div>
            ) : (
              <>
                <ul>{s.copyLines.map((l, i) => <li key={i}>{l}</li>)}</ul>
                <div className="row">
                  <button onClick={() => { setDraftLines([...s.copyLines!]); setDraftRequest({ ...s.copyRequest }); }}>Edit & refine…</button>
                  <button className="primary" onClick={next}>Continue to layout →</button>
                </div>
              </>
            )}
            {s.copyRounds.length > 1 && (
              <details><summary>Earlier rounds</summary>
                {s.copyRounds.map((r, i) => (
                  <div key={i} className="round small">
                    <b>{i + 1}. {r.source}</b>
                    <ul>{r.copyLines.map((l, j) => <li key={j}>{l}</li>)}</ul>
                    <button onClick={() => patch({ copyLines: r.copyLines, copyRequest: r.copyRequest, layoutModel: undefined, layout: undefined })}>Restore</button>
                  </div>
                ))}
              </details>
            )}
          </Panel>
        )}
      </div>
    </div>
  );
}
