import { useState } from "react";
import type { ConceptSpec } from "../types";

interface Props {
  title: string;
  initial?: ConceptSpec;
  submitLabel: string;
  busy: boolean;
  onSubmit: (s: ConceptSpec) => void;
  onCancel: () => void;
}

/** Process 8 [human specify] -> custom_concept_1, and process 9 [human modify] -> editable_concept_2. */
export function ConceptForm({ title, initial, submitLabel, busy, onSubmit, onCancel }: Props) {
  const [name, setName] = useState(initial?.name ?? "");
  const [criteria, setCriteria] = useState(initial?.criteria ?? "");
  const valid = name.trim().length > 0 && name.length <= 120 && criteria.trim().length > 0 && criteria.length <= 1000;
  return (
    <div className="concept-form">
      <h3>{title}</h3>
      <label>Name<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Billing surprises" /></label>
      <label>Inclusion criteria
        <textarea rows={3} value={criteria} maxLength={1000} onChange={(e) => setCriteria(e.target.value)}
          placeholder="Does the text describe being charged unexpectedly?" />
      </label>
      <div className="row">
        <button className="primary" disabled={!valid || busy} onClick={() => onSubmit({ name: name.trim(), criteria: criteria.trim() })}>{submitLabel}</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
      <p className="muted small">model_1 will score every text against these criteria.</p>
    </div>
  );
}
