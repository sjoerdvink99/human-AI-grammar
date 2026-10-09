import { useMemo } from "react";
import { api } from "../api";
import CropGrid from "../components/CropGrid";
import type { ViewProps } from "../App";

/**
 * Process 6: r10 + r17 + r23 + r24 → [model_2 translate] → r25 → [tool_3 compose] → r26
 *   → [tool_3 expand] → r27 + r28 → [tool_3 train] → r29 + r30
 */
export default function TrainView({ state, run, busy, go }: ViewProps) {
  const c = state.concept;
  const byId = useMemo(() => new Map(state.crops.map((x) => [x.id, x])), [state.crops]);
  if (!c) return <p className="muted">Name a concept in the Discover step first.</p>;
  const ready = !!(c.positives?.length && c.negatives?.length);
  const desc = state.descriptors;

  const topDims = (v: number[], n = 8) =>
    v.map((x, i) => ({ d: desc[i], x })).sort((a, b) => Math.abs(b.x) - Math.abs(a.x)).slice(0, n);

  return (
    <section>
      <h2>Train “{c.name}”</h2>
      <p className="muted">
        The concept name and kept phrases ({c.keptPhrases?.length ?? 0}) are embedded by <b>model_2</b> (r25) and averaged into a
        text prior (r26). Your {c.positives?.length ?? 0} positives and {c.negatives?.length ?? 0} negatives become a labelled
        training set (r27, r28). A logistic-regression classifier starts from and is pulled toward the text prior, giving
        weights (r29) and a bias (r30).
      </p>
      <button className="primary" disabled={busy || !ready} onClick={() => run(() => api.post("/api/train"))}>
        {c.model ? "Retrain" : "Train concept"}
      </button>
      {!ready && <p className="muted">Select positives and negatives in the Collect step first.</p>}

      {c.textEmbeddings && c.textPrior && (
        <div className="two-col">
          <div>
            <h3>Text embeddings (r25)</h3>
            <table className="small">
              <tbody>
                {c.textEmbeddings.map((t) => (
                  <tr key={t.text}>
                    <td>{t.text}</td>
                    <td className="muted">{topDims(t.vector, 4).filter((d) => d.x > 0).map((d) => d.d).join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h3>Text prior (r26) — strongest descriptors</h3>
            <Bars items={topDims(c.textPrior, 10)} />
          </div>
          <div>
            {c.model && (
              <>
                <h3>Classifier (r29 weights, r30 bias = {c.model.bias.toFixed(2)})</h3>
                <Bars items={topDims(c.model.weights, 12)} signed />
                <p className="small muted">trained {new Date(c.model.trainedAt).toLocaleString()}</p>
                <button className="primary" onClick={() => go("evaluate")}>Evaluate →</button>
              </>
            )}
          </div>
        </div>
      )}

      {c.training && (
        <>
          <h3>Training set (r27 images, r28 labels)</h3>
          <CropGrid
            crops={c.training.map((r) => byId.get(r.cropId)!).filter(Boolean)}
            size={64}
            note={(x) => {
              const r = c.training!.find((t) => t.cropId === x.id)!;
              return <span className={r.label ? "pos" : "neg"}>{r.label} · {r.split}</span>;
            }}
          />
        </>
      )}
    </section>
  );
}

function Bars({ items, signed }: { items: { d: string; x: number }[]; signed?: boolean }) {
  const max = Math.max(1e-6, ...items.map((i) => Math.abs(i.x)));
  return (
    <div className="bars">
      {items.map((i) => (
        <div key={i.d} className="bar-row">
          <span className="bar-label">{i.d}</span>
          <span className="bar-track">
            <span className={`bar ${i.x < 0 ? "neg" : ""}`} style={{ width: `${(Math.abs(i.x) / max) * 100}%` }} />
          </span>
          <span className="bar-val">{signed ? i.x.toFixed(2) : i.x.toFixed(2)}</span>
        </div>
      ))}
    </div>
  );
}
