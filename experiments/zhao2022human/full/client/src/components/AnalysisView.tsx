// Process 5: analysis_view_1 — concept patches, concept images, TCAV scores and confusion matrix,
// plus the user's diagnosis ([human evaluate]).
import { useEffect, useState } from "react";
import { api, fileUrl } from "../api";
import type { Concept, ImageItem, Patch } from "../types";
import { Bars, ConfusionMatrix } from "./charts";

export default function AnalysisView({ concept, images, patchById, refresh, report }: {
  concept: Concept | null; images: ImageItem[]; patchById: Map<string, Patch>; refresh: () => Promise<void>; report: (e: unknown) => void;
}) {
  const [threshold, setThreshold] = useState(0.7);
  const [maxCount, setMaxCount] = useState(40);
  const d = concept?.diagnosis;
  const [text, setText] = useState(d?.diagnosis ?? "");
  useEffect(() => setText(d?.diagnosis ?? ""), [concept?.id, d]);
  if (!concept) return <p className="muted">Create and train a concept first.</p>;
  if (!concept.rounds.length) return <p className="muted">Train “{concept.name}” first (Concept tab).</p>;
  const imgById = new Map(images.map((i) => [i.id, i]));
  const ci = (d?.conceptImages ?? []).map((id) => imgById.get(id)).filter(Boolean) as ImageItem[];
  const wrong = ci.filter((i) => i.pred !== i.gt).length;
  const overallAcc = images.length ? images.filter((i) => i.pred === i.gt).length / images.length : 0;

  return (
    <div className="analysis">
      <div className="row">
        <label>score ≥ <input type="number" min={0} max={1} step={0.05} value={threshold} onChange={(e) => setThreshold(+e.target.value)} /></label>
        <label>max patches <input type="number" min={1} max={200} value={maxCount} onChange={(e) => setMaxCount(+e.target.value)} /></label>
        <button className="primary" onClick={() => api.diagnose(concept.id, threshold, maxCount).then(refresh).catch(report)}>{d ? "Recompute" : "Analyse concept"}</button>
      </div>
      {d && (
        <>
          <h3>Top concept patches ({d.conceptPatches.length})</h3>
          <div className="strip">
            {d.conceptPatches.map((id) => { const p = patchById.get(id); return p ? <img key={id} className="thumb-s" src={fileUrl(p.file)} alt="" title={id} /> : null; })}
            {!d.conceptPatches.length && <span className="muted">No patch reaches the threshold — lower it.</span>}
          </div>
          <h3>Images containing the concept ({ci.length})</h3>
          <p className="kpi">
            Task-model accuracy on these: <strong>{ci.length ? Math.round(((ci.length - wrong) / ci.length) * 100) : 0}%</strong>
            <span className="muted"> vs. {Math.round(overallAcc * 100)}% overall · {wrong} error(s)</span>
          </p>
          <div className="gallery">
            {ci.map((img) => (
              <figure key={img.id} className={img.pred === img.gt ? "ok" : "bad"}>
                <img src={fileUrl(img.file)} alt="" />
                <figcaption>{img.gt}{img.pred !== img.gt && <> → <b>{img.pred}</b></>}</figcaption>
              </figure>
            ))}
          </div>
          <div className="two-col">
            <Bars title="TCAV score per predicted class" color="#7048e8"
              items={d.tcav.map((t) => ({ label: t.cls, value: t.score, sub: `n=${t.n}` }))} />
            <ConfusionMatrix title="Confusion matrix on concept images" classes={d.classes} m={d.confusion} />
          </div>
          <p className="muted small">TCAV: share of images predicted as each class whose prediction becomes more likely when moving their activations along the concept direction (0.5 ≈ no influence).</p>
          <label className="field">Diagnosis — what weakness does this concept reveal?
            <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. the model confuses squares with circles when corners are rounded" />
          </label>
          <button onClick={() => api.diagnosis(concept.id, text).then(refresh).catch(report)}>Save diagnosis</button>
          {d.diagnosis && <span className="muted"> saved</span>}
        </>
      )}
    </div>
  );
}
