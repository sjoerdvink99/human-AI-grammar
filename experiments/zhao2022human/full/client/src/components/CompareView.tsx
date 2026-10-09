// Process 6: compare the task model with another model on the concept images.
import { useEffect, useState } from "react";
import { api, fileUrl } from "../api";
import type { Comparison, Concept, ImageItem } from "../types";
import { Bars, ConfusionMatrix } from "./charts";

const acc = (m: number[][]) => {
  const total = m.flat().reduce((a, b) => a + b, 0);
  return total ? m.reduce((a, r, i) => a + r[i], 0) / total : 0;
};

export default function CompareView({ concept, images, models, taskModel, busy, refresh, report }: {
  concept: Concept | null; images: ImageItem[]; models: string[]; taskModel: string; busy: boolean; refresh: () => Promise<void>; report: (e: unknown) => void;
}) {
  const [model, setModel] = useState(models.find((m) => m !== taskModel) ?? models[0]);
  if (!concept) return <p className="muted">Create and train a concept first.</p>;
  if (!concept.diagnosis) return <p className="muted">Run the analysis for “{concept.name}” first (Diagnose tab).</p>;
  return (
    <div className="compare">
      <div className="row">
        <label>Comparison model{" "}
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            {models.map((m) => <option key={m} value={m}>{m}{m === taskModel ? " (same as task model)" : ""}</option>)}
          </select>
        </label>
        <button className="primary" disabled={busy} onClick={() => api.compare(concept.id, model).then(refresh).catch(report)}>Compare on {concept.diagnosis.conceptImages.length} concept images</button>
      </div>
      {[...concept.comparisons].map((c, i) => ({ c, i })).reverse().map(({ c, i }) => (
        <ComparisonCard key={i} index={i} c={c} conceptId={concept.id} taskModel={taskModel} images={images} refresh={refresh} report={report} />
      ))}
    </div>
  );
}

function ComparisonCard({ c, index, conceptId, taskModel, images, refresh, report }: {
  c: Comparison; index: number; conceptId: string; taskModel: string; images: ImageItem[]; refresh: () => Promise<void>; report: (e: unknown) => void;
}) {
  const [text, setText] = useState(c.judgment ?? "");
  useEffect(() => setText(c.judgment ?? ""), [c.judgment]);
  const imgById = new Map(images.map((i) => [i.id, i]));
  const disagreements = Object.entries(c.predictions).map(([id, p]) => ({ img: imgById.get(id)!, other: p })).filter((x) => x.img && x.img.pred !== x.other);
  const recall = (m: number[][], k: number) => { const s = m[k].reduce((a, b) => a + b, 0); return s ? m[k][k] / s : 0; };
  return (
    <section className="card">
      <h3>{taskModel} vs. {c.model}</h3>
      <Bars title="Accuracy on concept images" items={[
        { label: taskModel, value: acc(c.confusion), color: "#4c6ef5" },
        { label: c.model, value: acc(c.otherConfusion), color: "#f08c00" },
      ]} />
      <div className="three-col">
        <ConfusionMatrix title={taskModel} classes={c.classes} m={c.confusion} />
        <ConfusionMatrix title={c.model} classes={c.classes} m={c.otherConfusion} />
        <ConfusionMatrix title={`difference (${c.model} − ${taskModel})`} classes={c.classes} m={c.difference} diff />
      </div>
      <p className="muted small">Difference: blue cells = {c.model} is better there (more correct on the diagonal, fewer errors off it); red = worse.</p>
      <Bars title={`Per-class recall: ${c.model} − ${taskModel}`} max={1}
        format={() => ""}
        items={c.classes.map((cls, k) => {
          const dv = recall(c.otherConfusion, k) - recall(c.confusion, k);
          return { label: cls, value: Math.abs(dv), color: dv >= 0 ? "#2166ac" : "#b2182b", sub: dv >= 0 ? `+${Math.round(dv * 100)} pts` : `${Math.round(dv * 100)} pts` };
        })} />
      {disagreements.length > 0 && (
        <>
          <h4>Images where the models disagree ({disagreements.length})</h4>
          <div className="gallery">
            {disagreements.map(({ img, other }) => (
              <figure key={img.id}>
                <img src={fileUrl(img.file)} alt="" />
                <figcaption>true {img.gt}<br /><span className={img.pred === img.gt ? "ok" : "bad"}>{taskModel}: {img.pred}</span><br /><span className={other === img.gt ? "ok" : "bad"}>{c.model}: {other}</span></figcaption>
              </figure>
            ))}
          </div>
        </>
      )}
      <label className="field">Which model handles this concept better?
        <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <button onClick={() => api.compareJudgment(conceptId, index, text).then(refresh).catch(report)}>Save judgment</button>
    </section>
  );
}
