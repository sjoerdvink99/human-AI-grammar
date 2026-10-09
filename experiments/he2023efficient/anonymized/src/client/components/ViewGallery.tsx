// r4* candidate views with r6* scores, and r5 (view model weights).
import type { Dataset, Predictions, View, ViewModel, ViewScore } from "../../shared/types.ts";
import { DESCRIPTOR_NAMES } from "../../shared/types.ts";
import { DESCRIPTOR_HELP } from "../../shared/tools.ts";
import { Scatterplot } from "./Scatterplot.tsx";

export function WeightBars({ model }: { model: ViewModel }) {
  return (
    <div className="weights">
      {DESCRIPTOR_NAMES.map((d) => {
        const w = model.weights[d];
        return (
          <div key={d} className="weight-row" title={DESCRIPTOR_HELP[d]}>
            <span className="bar-label">{d}</span>
            <span className="diverging">
              <span className="mid" />
              <span className={w >= 0 ? "pos" : "neg"} style={{ width: `${Math.abs(w) * 50}%`, [w >= 0 ? "left" : "right"]: "50%" }} />
            </span>
            <span className="bar-value">{w.toFixed(2)}</span>
          </div>
        );
      })}
      <p className="muted small">{model.rationale}</p>
    </div>
  );
}

export function ViewGallery(props: {
  dataset: Dataset;
  predictions: Predictions;
  views: View[];
  scores: ViewScore[] | null;
  topIds: Set<string>;
}) {
  const scoreOf = new Map((props.scores ?? []).map((s) => [s.viewId, s]));
  const ordered = props.scores ? [...props.views].sort((a, b) => (scoreOf.get(b.id)?.score ?? 0) - (scoreOf.get(a.id)?.score ?? 0)) : props.views;
  return (
    <div className="gallery">
      {ordered.map((v) => {
        const s = scoreOf.get(v.id);
        return (
          <figure key={v.id} className={`thumb ${props.topIds.has(v.id) ? "top" : ""}`}>
            <Scatterplot dataset={props.dataset} predictions={props.predictions} view={v} width={190} height={150} />
            <figcaption>
              <div className="row between">
                <span>{v.x} × {v.y}</span>
                {s ? <span className="score">{s.score.toFixed(2)}</span> : <span className="muted">…</span>}
              </div>
              {s && (
                <>
                  <span className="scorebar"><span style={{ width: `${s.score * 100}%` }} /></span>
                  <div className="muted tiny">{s.reason}</div>
                </>
              )}
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}
