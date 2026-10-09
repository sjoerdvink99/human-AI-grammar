// Process 3 (identify and label a visual concept) and process 4 (train and refine) controls.
import { useEffect, useState } from "react";
import { api, fileUrl } from "../api";
import type { Concept, ConceptLabel, LabeledPatch, Patch } from "../types";
import CropModal from "./CropModal";
import { scoreColor } from "./PatchView";

interface Props {
  concept: Concept | null;
  concepts: Concept[];
  setActive: (id: string | null) => void;
  patchById: Map<string, Patch>;
  selected: Set<string>; // selected_examples
  clearSelection: () => void;
  confidence: { min: number; max: number }; // confidence_filter
  setConfidence: (c: { min: number; max: number }) => void;
  candidates: string[]; // candidate_patches
  busy: boolean;
  refresh: () => Promise<void>;
  report: (e: unknown) => void;
}

export default function ConceptPanel(p: Props) {
  const c = p.concept;
  const [name, setName] = useState(c?.name ?? "");
  const [cropping, setCropping] = useState<LabeledPatch | null>(null);
  const last = c?.rounds.at(-1);
  const [judgment, setJudgment] = useState(last?.judgment ?? "");
  useEffect(() => setName(c?.name ?? ""), [c?.id]);
  useEffect(() => setJudgment(last?.judgment ?? ""), [c?.id, last?.round]);

  const saveLabels = async (labeled: LabeledPatch[]) => {
    if (!c) return;
    await api.updateConcept(c.id, { labeled }).catch(p.report);
    await p.refresh();
  };

  // [human specify] concept_name + [human assign] concept_labels for selected_examples
  const assignSelected = async (label: ConceptLabel) => {
    const ids = [...p.selected];
    if (!ids.length) return;
    try {
      if (!c) {
        if (!name.trim()) throw new Error("Name the concept first.");
        const created = await api.createConcept(name.trim(), ids.map((patchId) => ({ patchId, label })));
        await p.refresh();
        p.setActive(created.id);
      } else {
        const map = new Map(c.labeled.map((l) => [l.patchId, l]));
        for (const id of ids) map.set(id, { ...map.get(id), patchId: id, label });
        if (name.trim() && name.trim() !== c.name) await api.updateConcept(c.id, { name: name.trim() });
        await saveLabels([...map.values()]);
      }
      p.clearSelection();
    } catch (e) {
      p.report(e);
    }
  };

  // loop step [human assign]: label a reviewed candidate
  const labelOne = (patchId: string, label: ConceptLabel | null) => {
    if (!c) return;
    const rest = c.labeled.filter((l) => l.patchId !== patchId);
    const prev = c.labeled.find((l) => l.patchId === patchId);
    saveLabels(label ? [...rest, { ...prev, patchId, label }] : rest);
  };

  const train = async () => {
    if (!c) return;
    if (last && judgment !== (last.judgment ?? "")) await api.judgment(c.id, last.round, judgment).catch(p.report);
    await api.train(c.id).catch(p.report);
    await p.refresh();
  };

  const labeledMap = new Map((c?.labeled ?? []).map((l) => [l.patchId, l.label]));
  const pos = c?.labeled.filter((l) => l.label === "positive") ?? [];
  const neg = c?.labeled.filter((l) => l.label === "negative") ?? [];

  return (
    <div className="concept-panel">
      <div className="row">
        <select value={c?.id ?? ""} onChange={(e) => p.setActive(e.target.value || null)}>
          <option value="">+ New concept</option>
          {p.concepts.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.rounds.length} rounds)</option>)}
        </select>
        {c && <button className="ghost" onClick={async () => { if (confirm(`Delete concept "${c.name}"?`)) { await api.deleteConcept(c.id); p.setActive(null); await p.refresh(); } }}>Delete</button>}
      </div>

      <h3>1 · Name and label examples</h3>
      <label className="field">Concept name
        <input value={name} placeholder="e.g. striped background" onChange={(e) => setName(e.target.value)}
          onBlur={() => c && name.trim() && name.trim() !== c.name && api.updateConcept(c.id, { name: name.trim() }).then(p.refresh)} />
      </label>
      <p className="muted">{p.selected.size} patch(es) selected in the view. Click or drag on the grid to select; Alt-drag removes.</p>
      <div className="row">
        <button disabled={!p.selected.size} onClick={() => assignSelected("positive")}>+ Label selected positive</button>
        <button disabled={!p.selected.size} onClick={() => assignSelected("negative")}>− Label selected negative</button>
        {p.selected.size > 0 && <button className="ghost" onClick={p.clearSelection}>Clear selection</button>}
      </div>

      {c && (
        <>
          <LabeledStrip title={`Positive (${pos.length})`} items={pos} patchById={p.patchById} onToggle={(l) => labelOne(l.patchId, "negative")} onRemove={(l) => labelOne(l.patchId, null)} onCrop={setCropping} />
          <LabeledStrip title={`Negative (${neg.length})`} items={neg} patchById={p.patchById} onToggle={(l) => labelOne(l.patchId, "positive")} onRemove={(l) => labelOne(l.patchId, null)} />

          <h3>2 · Train concept classifier</h3>
          <button className="primary" disabled={p.busy || !pos.length || !neg.length} onClick={train}>
            {c.rounds.length ? `Retrain (round ${c.rounds.length + 1})` : "Train"}
          </button>
          {(!pos.length || !neg.length) && <p className="muted">Needs at least one positive and one negative example.</p>}

          {c.rounds.length > 0 && (
            <details className="rounds" open={c.rounds.length > 1}>
              <summary>Training rounds ({c.rounds.length})</summary>
              <table>
                <thead><tr><th>#</th><th>labels</th><th>augmented</th><th>train acc.</th><th>judgment</th></tr></thead>
                <tbody>
                  {c.rounds.map((r) => (
                    <tr key={r.round} title={r.extractor.note}>
                      <td>{r.round}</td>
                      <td>{r.labeled.filter((l) => l.label === "positive").length}+ / {r.labeled.filter((l) => l.label === "negative").length}−</td>
                      <td>{r.augmentedCount}</td>
                      <td>{Math.round(r.extractor.trainAccuracy * 100)}%</td>
                      <td className="judgment-cell">{r.judgment ?? <span className="muted">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}

          {last && c.scores && (
            <>
              <p className="muted small">Classifier note (round {last.round}): {last.extractor.note}</p>
              <h3>3 · Review retrieved patches</h3>
              <ScoreHistogram scores={c.scores} confidence={p.confidence} />
              <div className="row range">
                <label>min <input type="range" min={0} max={1} step={0.01} value={p.confidence.min} onChange={(e) => p.setConfidence({ ...p.confidence, min: Math.min(+e.target.value, p.confidence.max) })} /> {p.confidence.min.toFixed(2)}</label>
                <label>max <input type="range" min={0} max={1} step={0.01} value={p.confidence.max} onChange={(e) => p.setConfidence({ ...p.confidence, max: Math.max(+e.target.value, p.confidence.min) })} /> {p.confidence.max.toFixed(2)}</label>
              </div>
              <div className="row">
                <button className="ghost" onClick={() => p.setConfidence({ min: 0.8, max: 1 })}>High confidence</button>
                <button className="ghost" onClick={() => p.setConfidence({ min: 0.35, max: 0.65 })}>Uncertain</button>
                <button className="ghost" onClick={() => p.setConfidence({ min: 0, max: 0.2 })}>Low confidence</button>
              </div>
              <p className="muted">{p.candidates.length} patch(es) in range (outlined in the view). Mark the ones that are wrong or right:</p>
              <div className="candidates">
                {p.candidates.slice(0, 60).map((id) => {
                  const patch = p.patchById.get(id);
                  if (!patch) return null;
                  const lab = labeledMap.get(id);
                  return (
                    <div key={id} className={`cand-item ${lab ?? ""}`}>
                      <img src={fileUrl(patch.file)} alt="" style={{ outlineColor: scoreColor(c.scores![id] ?? 0) }} />
                      <span className="score">{(c.scores![id] ?? 0).toFixed(2)}</span>
                      <span className="cand-btns">
                        <button title="positive" className={lab === "positive" ? "on" : ""} onClick={() => labelOne(id, lab === "positive" ? null : "positive")}>+</button>
                        <button title="negative" className={lab === "negative" ? "on" : ""} onClick={() => labelOne(id, lab === "negative" ? null : "negative")}>−</button>
                      </span>
                    </div>
                  );
                })}
              </div>
              {p.candidates.length > 60 && <p className="muted">Showing the first 60 by score.</p>}
              <label className="field">Does this match the concept? (judgment for round {last.round})
                <textarea rows={2} value={judgment} onChange={(e) => setJudgment(e.target.value)} placeholder="e.g. good on stripes, but also fires on checkerboards"
                  onBlur={() => judgment !== (last.judgment ?? "") && api.judgment(c.id, last.round, judgment).then(p.refresh)} />
              </label>
              <button className="primary" disabled={p.busy} onClick={train}>Retrain with new labels</button>
            </>
          )}
        </>
      )}

      {cropping && c && p.patchById.get(cropping.patchId) && (
        <CropModal
          patch={p.patchById.get(cropping.patchId)!}
          initial={cropping.crop}
          onCancel={() => setCropping(null)}
          onDone={(crop) => {
            const l = cropping;
            setCropping(null);
            saveLabels(c.labeled.map((x) => (x.patchId === l.patchId ? { patchId: x.patchId, label: x.label, ...(crop ? { crop } : {}) } : x)));
          }}
        />
      )}
    </div>
  );
}

function LabeledStrip({ title, items, patchById, onToggle, onRemove, onCrop }: {
  title: string; items: LabeledPatch[]; patchById: Map<string, Patch>;
  onToggle: (l: LabeledPatch) => void; onRemove: (l: LabeledPatch) => void; onCrop?: (l: LabeledPatch) => void;
}) {
  return (
    <div className="labeled">
      <h4>{title}</h4>
      <div className="strip">
        {items.map((l) => {
          const patch = patchById.get(l.patchId);
          if (!patch) return null;
          const S = 44;
          return (
            <div key={l.patchId} className="lab-item" title={l.patchId}>
              <div className="lab-thumb" style={{ width: S, height: S }}>
                {l.crop ? (
                  <img src={fileUrl(patch.file)} alt="" style={{ width: S / l.crop.w, height: S / l.crop.h, marginLeft: (-l.crop.x * S) / l.crop.w, marginTop: (-l.crop.y * S) / l.crop.h }} />
                ) : (
                  <img src={fileUrl(patch.file)} alt="" style={{ width: S, height: S }} />
                )}
              </div>
              <span className="lab-btns">
                {onCrop && <button title="crop" onClick={() => onCrop(l)}>✂</button>}
                <button title="flip label" onClick={() => onToggle(l)}>⇄</button>
                <button title="remove" onClick={() => onRemove(l)}>×</button>
              </span>
            </div>
          );
        })}
        {!items.length && <span className="muted">none</span>}
      </div>
    </div>
  );
}

function ScoreHistogram({ scores, confidence }: { scores: Record<string, number>; confidence: { min: number; max: number } }) {
  const B = 20;
  const bins = new Array(B).fill(0);
  for (const s of Object.values(scores)) bins[Math.min(B - 1, Math.floor(s * B))]++;
  const max = Math.max(1, ...bins);
  const W = 300, H = 60;
  return (
    <svg width={W} height={H + 14} className="hist" role="img" aria-label="distribution of concept scores">
      {bins.map((v, i) => {
        const x0 = i / B;
        const inRange = x0 + 1 / B > confidence.min && x0 < confidence.max;
        const h = (v / max) * H;
        return <rect key={i} x={(i * W) / B + 1} y={H - h} width={W / B - 2} height={h} fill={inRange ? scoreColor(x0 + 0.5 / B) : "#ddd"} stroke={inRange ? "#555" : "none"} strokeWidth={0.5}><title>{`${x0.toFixed(2)}–${(x0 + 1 / B).toFixed(2)}: ${v}`}</title></rect>;
      })}
      <text x={0} y={H + 12} fontSize={10}>0</text>
      <text x={W} y={H + 12} fontSize={10} textAnchor="end">1 concept score</text>
    </svg>
  );
}
