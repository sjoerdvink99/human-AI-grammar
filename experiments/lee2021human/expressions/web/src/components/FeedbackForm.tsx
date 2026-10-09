// Process 4 [human specify]: selected_feature → feature_feedback (instruction record).
import { useMemo, useState } from "react";
import { AnalysisView, DIMENSIONS, DIMENSION_LABELS, Dimension, FEATURE_INFO, Feature, FeatureFeedback } from "../api.ts";
import { parseRules } from "../../../server/src/tools/rules.ts";

type Action = FeatureFeedback["action"];

export default function FeedbackForm({
  feature,
  view,
  busy,
  onSubmit,
  onCancel,
}: {
  feature: Feature;
  view: AnalysisView;
  busy: boolean;
  onSubmit: (fb: FeatureFeedback) => void;
  onCancel: () => void;
}) {
  const rules = useMemo(() => parseRules(view.rules.text), [view.rules.text]);
  const defaultDim =
    view.salient_features.find((s) => s.feature === feature)?.dimension ?? rules.find((r) => r.feature === feature)?.dimension ?? "range_of_motion";
  const [dimension, setDimension] = useState<Dimension>(defaultDim);
  const matching = rules.filter((r) => r.feature === feature && r.dimension === dimension);
  const first = matching[0];
  const [action, setAction] = useState<Action>(first ? (first.enabled ? "disable" : "enable") : "set_threshold");
  const [operator, setOperator] = useState<"<" | ">">(first?.op ?? "<");
  const [threshold, setThreshold] = useState<string>(String(first?.threshold ?? +view.affected_features[feature].toFixed(2)));
  const [relative, setRelative] = useState<boolean>(first?.relative ?? false);
  const [weight, setWeight] = useState<string>(String(first?.weight ?? 1));
  const [comment, setComment] = useState("");

  const changeDim = (d: Dimension) => {
    setDimension(d);
    const r = rules.find((x) => x.feature === feature && x.dimension === d);
    setAction(r ? (r.enabled ? "disable" : "enable") : "set_threshold");
    if (r) {
      setOperator(r.op);
      setThreshold(String(r.threshold));
      setRelative(r.relative);
      setWeight(String(r.weight));
    }
  };

  const a = view.affected_features[feature];
  const u = view.unaffected_features[feature];
  const thrNum = Number(threshold);
  const effective = relative ? thrNum * u : thrNum;
  const wouldFire = Number.isFinite(effective) && (operator === "<" ? a < effective : a > effective);
  const hasRules = matching.length > 0;

  const actions: { v: Action; label: string; enabled: boolean }[] = [
    { v: "disable", label: `Not relevant for ${DIMENSION_LABELS[dimension].toLowerCase()} — turn its rules off`, enabled: matching.some((r) => r.enabled) },
    { v: "enable", label: "Relevant — turn its rules back on", enabled: matching.some((r) => !r.enabled) },
    { v: "set_threshold", label: hasRules ? "Change the threshold" : "Add a rule for this feature", enabled: true },
    { v: "set_weight", label: "Change its importance (rule weight)", enabled: hasRules },
  ];

  return (
    <form
      className="feedback"
      onSubmit={(e) => {
        e.preventDefault();
        const fb: FeatureFeedback = { feature, dimension, action, comment };
        if (action === "set_threshold") Object.assign(fb, { operator, threshold: thrNum, relative });
        if (action === "set_weight") fb.weight = Number(weight);
        onSubmit(fb);
      }}
    >
      <div className="selected-feature">
        <b>{FEATURE_INFO[feature].label}</b> <span className="tag">selected_feature</span>
        <div className="small muted">
          affected {a} · unaffected {u} {FEATURE_INFO[feature].unit}
        </div>
      </div>
      <label>
        Dimension
        <select value={dimension} onChange={(e) => changeDim(e.target.value as Dimension)}>
          {DIMENSIONS.map((d) => (
            <option key={d} value={d}>
              {DIMENSION_LABELS[d]}
            </option>
          ))}
        </select>
      </label>
      <div className="small muted">
        {hasRules ? `Rules using it: ${matching.map((r) => r.name + (r.enabled ? "" : " (off)")).join(", ")}` : "No rule uses this feature for this dimension yet."}
      </div>
      <div className="actions">
        {actions.map((x) => (
          <label key={x.v} className={x.enabled ? "" : "disabled"}>
            <input type="radio" name="action" checked={action === x.v} disabled={!x.enabled} onChange={() => setAction(x.v)} /> {x.label}
          </label>
        ))}
      </div>
      {action === "set_threshold" && (
        <div className="thr-editor">
          Impaired when affected value is
          <select value={operator} onChange={(e) => setOperator(e.target.value as "<" | ">")}>
            <option value="<">below</option>
            <option value=">">above</option>
          </select>
          <input type="number" step="any" value={threshold} onChange={(e) => setThreshold(e.target.value)} style={{ width: 80 }} />
          <label>
            <input type="checkbox" checked={relative} onChange={(e) => setRelative(e.target.checked)} /> × unaffected value
          </label>
          <div className="small muted">
            = {Number.isFinite(effective) ? effective.toFixed(2) : "?"} → for this patient the rule would {wouldFire ? "fire (impaired)" : "not fire"}
          </div>
        </div>
      )}
      {action === "set_weight" && (
        <label>
          Weight <input type="number" min={0.1} step={0.1} value={weight} onChange={(e) => setWeight(e.target.value)} style={{ width: 80 }} />
          <span className="small muted"> (1 = default, 2 = twice as important)</span>
        </label>
      )}
      <textarea placeholder="Why? (optional, saved with the rules version)" value={comment} onChange={(e) => setComment(e.target.value)} rows={2} />
      <div className="row gap">
        <button className="primary" disabled={busy}>
          {busy ? "Updating…" : "Apply & re-score"}
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <p className="small muted">Changes create a new rules version used for all later assessments. The ML scores are kept; only rules, hybrid scores and labels are recomputed.</p>
    </form>
  );
}
