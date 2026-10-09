// Process 3: (analysis_view) → [human assign] → (therapist_assessment: label record)
import { useState } from "react";
import { DIMENSIONS, DIMENSION_LABELS, Dimension, QualityPrediction, TherapistAssessment } from "../api.ts";

export default function TherapistAssessmentForm({
  initial,
  predictions,
  onSave,
}: {
  initial: TherapistAssessment | null;
  predictions: QualityPrediction;
  onSave: (body: { labels: Record<Dimension, string | null>; notes: string }) => Promise<void>;
}) {
  const [labels, setLabels] = useState<Record<Dimension, string | null>>(
    initial?.labels ?? { range_of_motion: null, smoothness: null, compensation: null },
  );
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(!initial);

  if (!open && initial) {
    return (
      <div className="therapist done">
        <div className="row space">
          <b>Your assessment</b>
          <button className="link small" onClick={() => setOpen(true)}>
            Edit
          </button>
        </div>
        <div className="small muted">Saved {new Date(initial.savedAt).toLocaleString()}</div>
        {initial.notes && <p className="small">{initial.notes}</p>}
      </div>
    );
  }

  return (
    <form
      className="therapist"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
          await onSave({ labels, notes });
          setOpen(false);
        } finally {
          setSaving(false);
        }
      }}
    >
      <b>Your assessment</b> <span className="tag">therapist_assessment</span>
      {DIMENSIONS.map((d) => (
        <div key={d} className="row space assess-row">
          <span>{DIMENSION_LABELS[d]}</span>
          <span className="seg">
            {(["normal", "impaired"] as const).map((v) => (
              <button type="button" key={v} className={labels[d] === v ? `on ${v}` : ""} onClick={() => setLabels({ ...labels, [d]: labels[d] === v ? null : v })}>
                {v}
              </button>
            ))}
            <button type="button" className="ghost small" title="Copy the system's label" onClick={() => setLabels({ ...labels, [d]: predictions[d].label })}>
              = system
            </button>
          </span>
        </div>
      ))}
      <textarea placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
      <button className="primary" disabled={saving || DIMENSIONS.every((d) => !labels[d])}>
        Save assessment
      </button>
    </form>
  );
}
