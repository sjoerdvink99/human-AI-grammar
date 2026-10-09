// human specify -> r3 (view spec, instruction record).
import type { ViewFocus, ViewSpec } from "../../shared/types.ts";

const FOCI: { value: ViewFocus; label: string; help: string }[] = [
  { value: "uncertainty", label: "Uncertain areas", help: "where the classifier is unsure" },
  { value: "class-separation", label: "Class separation", help: "where predicted classes split cleanly" },
  { value: "unlabelled-coverage", label: "Unlabelled regions", help: "areas without any labels yet" },
  { value: "outliers", label: "Outliers", help: "points far from the rest" },
];

export function SpecForm(props: {
  spec: ViewSpec;
  features: string[];
  classes: string[];
  onChange: (s: ViewSpec) => void;
  onSubmit: () => void;
  busy: boolean;
}) {
  const { spec, onChange } = props;
  const pairs = (spec.features.length * (spec.features.length - 1)) / 2;
  const toggle = (f: string) =>
    onChange({ ...spec, features: spec.features.includes(f) ? spec.features.filter((x) => x !== f) : [...spec.features, f] });

  return (
    <section className="panel">
      <h2>View request <span className="rep">r3 · instruction record</span></h2>
      <div className="field">
        <div className="field-label">Features to plot</div>
        <div className="chips">
          {props.features.map((f) => (
            <button key={f} className={`chip ${spec.features.includes(f) ? "on" : ""}`} onClick={() => toggle(f)} disabled={props.busy}>
              {f}
            </button>
          ))}
        </div>
        <div className="muted small">{pairs} candidate views (one per feature pair)</div>
      </div>
      <div className="field">
        <div className="field-label">Focus</div>
        <div className="seg">
          {FOCI.map((f) => (
            <button key={f.value} title={f.help} className={spec.focus === f.value ? "on" : ""} onClick={() => onChange({ ...spec, focus: f.value })} disabled={props.busy}>
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <div className="row gap">
        <label className="field">
          <div className="field-label">Target class</div>
          <select value={spec.targetClass ?? ""} onChange={(e) => onChange({ ...spec, targetClass: e.target.value || null })} disabled={props.busy}>
            <option value="">(any)</option>
            {props.classes.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="field">
          <div className="field-label">Views to keep</div>
          <input type="number" min={1} max={6} value={spec.maxViews} disabled={props.busy}
            onChange={(e) => onChange({ ...spec, maxViews: Math.max(1, Math.min(6, Number(e.target.value) || 1)) })} />
        </label>
      </div>
      <label className="field">
        <div className="field-label">Note to the view recommender (optional)</div>
        <textarea rows={2} value={spec.note} placeholder="e.g. I suspect a fault type hides at high vibration" disabled={props.busy}
          onChange={(e) => onChange({ ...spec, note: e.target.value })} />
      </label>
      <button className="primary" disabled={props.busy || pairs < 1} onClick={props.onSubmit}>
        Generate views
      </button>
      {pairs < 1 && <div className="muted small">Choose at least two features.</div>}
    </section>
  );
}
