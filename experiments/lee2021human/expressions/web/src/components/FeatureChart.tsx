// affected_features vs unaffected_features with salient_features highlighted.
// Process 4 [human select]: clicking a row sets selected_feature.
import { AnalysisView, DIMENSION_LABELS, FEATURES, FEATURE_INFO, Feature, Round } from "../api.ts";

const fmt = (v: number) => Number.isInteger(v) ? String(v) : (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));

export default function FeatureChart({
  view,
  round,
  selected,
  onSelect,
}: {
  view: AnalysisView;
  round: Round;
  selected: Feature | null;
  onSelect: (f: Feature) => void;
}) {
  const salient = new Map<Feature, string[]>();
  for (const s of view.salient_features) salient.set(s.feature, [...(salient.get(s.feature) ?? []), DIMENSION_LABELS[s.dimension]]);
  const ordered = [...FEATURES].sort((a, b) => Number(salient.has(b)) - Number(salient.has(a)));

  return (
    <div className="featchart">
      <div className="legend small">
        <span className="sw affected" /> affected ({view.side}) <span className="sw unaffected" /> unaffected
      </div>
      {ordered.map((f) => {
        const a = view.affected_features[f];
        const u = view.unaffected_features[f];
        const firings = round.rule_scores.firings.filter((x) => x.feature === f);
        const values = [a, u, ...firings.map((x) => x.rhs)];
        const lo = Math.min(0, ...values);
        const hi = Math.max(...values) * 1.1 || 1;
        const pos = (v: number) => `${((v - lo) / (hi - lo)) * 100}%`;
        const zero = pos(0);
        const bar = (v: number) => ({ left: v >= 0 ? zero : pos(v), width: `${(Math.abs(v) / (hi - lo)) * 100}%` });
        const reason = view.salient_features.filter((s) => s.feature === f).map((s) => s.reason).join(" ");
        return (
          <div key={f} className={`feat-row ${selected === f ? "selected" : ""} ${salient.has(f) ? "salient" : ""}`} onClick={() => onSelect(f)} title={reason || FEATURE_INFO[f].description}>
            <div className="feat-name">
              {salient.has(f) && <span className="star">★</span>}
              {FEATURE_INFO[f].label}
              {FEATURE_INFO[f].unit && <span className="muted small"> ({FEATURE_INFO[f].unit})</span>}
              {salient.has(f) && <div className="small muted">{salient.get(f)!.join(", ")}</div>}
            </div>
            <div className="feat-bars">
              <div className="bar-line">
                <span className="bar affected" style={bar(a)} />
                <span className="val">{fmt(a)}</span>
              </div>
              <div className="bar-line">
                <span className="bar unaffected" style={bar(u)} />
                <span className="val">{fmt(u)}</span>
              </div>
              {firings.map((x) => (
                <span key={x.name} className={`thr ${x.degree > 0.5 ? "fired" : ""}`} style={{ left: pos(x.rhs) }} title={`${x.text} — ${(x.degree * 100).toFixed(0)}%`} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
