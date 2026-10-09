import type { ReactNode } from "react";
import type { Grid, VaeWeights } from "../../shared/types.ts";
import { WEIGHT_RANGES } from "../../shared/modifiedVae.ts";
import { heightfieldToDataUrl } from "../lib/image.ts";

export type StepStatus = "todo" | "running" | "done" | "error";

/** One row of the pipeline list; `op` shows the grammar transformation it implements. */
export function Step({ n, op, title, status, children }: { n: number; op: string; title: string; status: StepStatus; children?: ReactNode }) {
  return (
    <div className={`step ${status}`}>
      <div className="step-head">
        <span className="step-n">{status === "done" ? "✓" : status === "running" ? <span className="spinner" /> : n}</span>
        <span className="step-title">{title}</span>
        <code className="step-op">{op}</code>
      </div>
      {children && <div className="step-body">{children}</div>}
    </div>
  );
}

export function HeightfieldImage({ grid, tiles = 2, size = 160 }: { grid: Grid; tiles?: number; size?: number }) {
  return <img className="heightfield" width={size} height={size} src={heightfieldToDataUrl(grid, 192, tiles)} alt="heightfield" />;
}

/** vae_weights shown as bars within their allowed ranges. */
export function WeightBars({ weights }: { weights: VaeWeights }) {
  return (
    <div className="weights">
      {Object.entries(WEIGHT_RANGES).map(([k, [lo, hi]]) => {
        const v = weights[k as keyof VaeWeights] as number;
        const zero = lo < 0 ? ((0 - lo) / (hi - lo)) * 100 : 0;
        const pos = ((v - lo) / (hi - lo)) * 100;
        return (
          <div className="weight" key={k}>
            <span className="wname">{k}</span>
            <span className="wbar">
              <span className="wfill" style={{ left: `${Math.min(zero, pos)}%`, width: `${Math.abs(pos - zero)}%` }} />
              {lo < 0 && <span className="wzero" style={{ left: `${zero}%` }} />}
            </span>
            <span className="wval">{v.toFixed(2)}</span>
          </div>
        );
      })}
      <div className="wmeta">training loss (MSE) <b>{weights.loss.toFixed(4)}</b> · {weights.epochs} epochs · {new Date(weights.trained_at).toLocaleString()}</div>
      {weights.rationale && <div className="wmeta"><i>{weights.rationale}</i></div>}
    </div>
  );
}
