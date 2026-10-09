// r11 (selection evaluation) shown next to r10, and human specify -> r12 (label choice).
import { useState } from "react";
import type { Predictions, SelectionStats } from "../../shared/types.ts";
import { classColor } from "../colors.ts";

export function SelectionPanel(props: {
  stats: SelectionStats;
  regions: number;
  picks: number;
  predictions: Predictions;
  classes: string[];
  label: string | null;
  onLabel: (c: string | null) => void;
  onClear: () => void;
  onCommit: () => void;
  busy: boolean;
}) {
  const { stats, predictions } = props;
  const [newClass, setNewClass] = useState("");
  const addNew = () => {
    const c = newClass.trim().replace(/\s+/g, "_");
    if (c) { props.onLabel(c); setNewClass(""); }
  };
  const classes = props.label && !props.classes.includes(props.label) ? [...props.classes, props.label] : props.classes;

  return (
    <section className="panel">
      <h2>Selection <span className="rep">r10 · r11 evaluation</span></h2>
      <div className="muted small">{props.regions} region(s) · {props.picks} picked point(s)</div>
      {stats.count === 0 ? (
        <p className="muted">Drag in a view to draw a region, or click points to pick them.</p>
      ) : (
        <>
          <div className="stats">
            <div><b>{stats.count}</b><span>selected</span></div>
            <div><b>{stats.unlabelled}</b><span>unlabelled</span></div>
            <div><b>{(stats.purity * 100).toFixed(0)}%</b><span>purity</span></div>
            <div><b>{(stats.meanEntropy * 100).toFixed(0)}%</b><span>uncertainty</span></div>
          </div>
          <div className="subhead">Predicted class mix</div>
          {predictions.classes.map((c) => (
            <div key={c} className="bar-row">
              <span className="swatch" style={{ background: classColor(c, predictions.classes) }} />
              <span className="bar-label">{c}</span>
              <span className="bar"><span style={{ width: `${(stats.predictedDistribution[c] ?? 0) * 100}%`, background: classColor(c, predictions.classes) }} /></span>
              <span className="bar-value">{((stats.predictedDistribution[c] ?? 0) * 100).toFixed(0)}%</span>
            </div>
          ))}
          {(() => {
            const undecided = 1 - Object.values(stats.predictedDistribution).reduce((a, b) => a + b, 0);
            return undecided > 0.001 ? <div className="muted small">{(undecided * 100).toFixed(0)}% undecided (no prediction yet)</div> : null;
          })()}
          {Object.keys(stats.existingLabels).length > 0 && (
            <div className="muted small">
              Already labelled: {Object.entries(stats.existingLabels).map(([k, v]) => `${k} ×${v}`).join(", ")} (will be overwritten)
            </div>
          )}
          <button className="link" onClick={props.onClear} disabled={props.busy}>Clear selection</button>
        </>
      )}

      <h2 className="mt">Label <span className="rep">r12 · instruction categorical</span></h2>
      <div className="chips">
        {classes.map((c) => (
          <button key={c} className={`chip ${props.label === c ? "on" : ""}`} disabled={props.busy}
            style={props.label === c ? { background: classColor(c, predictions.classes), borderColor: classColor(c, predictions.classes) } : {}}
            onClick={() => props.onLabel(props.label === c ? null : c)}>
            {c}
          </button>
        ))}
      </div>
      <div className="row gap small">
        <input placeholder="new class…" value={newClass} onChange={(e) => setNewClass(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addNew()} disabled={props.busy} />
        <button className="ghost" onClick={addNew} disabled={props.busy || !newClass.trim()}>Add</button>
      </div>
      <button className="primary mt" disabled={props.busy || stats.count === 0 || !props.label} onClick={props.onCommit}>
        Label {stats.count} point(s){props.label ? ` as “${props.label}”` : ""} & retrain
      </button>
    </section>
  );
}
