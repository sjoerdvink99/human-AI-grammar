import { useEffect, useState } from "react";
import type { Concept, ConceptSpec } from "../types";

export interface Proposal { kind: "merge" | "split"; sources: Concept[]; items: ConceptSpec[] }

interface Props {
  proposal: Proposal;
  busy: boolean;
  onRegenerate: () => void;
  onAccept: (s: ConceptSpec, origin: "merged" | "split") => void;
  onClose: () => void;
}

/** Processes 10 and 11: review merged_concept_1 / subconcepts_1 before they are committed. */
export function RefinePanel({ proposal, busy, onRegenerate, onAccept, onClose }: Props) {
  const [items, setItems] = useState(proposal.items);
  const [added, setAdded] = useState<number[]>([]);
  useEffect(() => { setItems(proposal.items); setAdded([]); }, [proposal]);
  const set = (i: number, s: Partial<ConceptSpec>) => setItems(items.map((x, j) => (j === i ? { ...x, ...s } : x)));
  const origin = proposal.kind === "merge" ? "merged" : "split";

  return (
    <div className="panel detail">
      <div className="detail-head">
        <h2>{proposal.kind === "merge" ? "Merged concept" : "Subconcepts"} (proposal)</h2>
        <button className="link" onClick={onClose}>✕</button>
      </div>
      <p className="muted small">From: {proposal.sources.map((c) => c.name).join(" + ")}</p>
      <p className="muted small">Review and edit; each accepted item is added as a concept and scored by model_1. Source concepts are kept (delete them from their detail panel if needed).</p>
      {items.map((it, i) => (
        <div key={i} className="concept-form">
          <label>Name<input value={it.name} onChange={(e) => set(i, { name: e.target.value })} /></label>
          <label>Inclusion criteria<textarea rows={3} value={it.criteria} onChange={(e) => set(i, { criteria: e.target.value })} /></label>
          <button className="primary" disabled={busy || added.includes(i) || !it.name.trim() || !it.criteria.trim()}
            onClick={() => { onAccept({ name: it.name.trim(), criteria: it.criteria.trim() }, origin); setAdded([...added, i]); }}>
            {added.includes(i) ? "Added" : "Add & score"}
          </button>
        </div>
      ))}
      <button disabled={busy} onClick={onRegenerate}>Regenerate</button>
    </div>
  );
}
