// Stage 1 — P1.1 human select (r2 on r1), P1.2 model_1 extract (→ r3 + r4).
import { post } from "../api.ts";
import { BoxSelect, Panel, Status, useTask } from "../components.tsx";
import { cutoutFromPolygon, normalizeUpload } from "../lib/canvas.ts";
import type { ProductMask } from "../../shared/schemas.ts";
import type { StepProps } from "../state.ts";
import { CropTool } from "./CropTool.tsx";

export function ProductStep({ s, patch, next }: StepProps) {
  const task = useTask();
  const src = s.sourceImage;

  async function extract() {
    if (!src || !s.region) return;
    await task.run("model_1 is segmenting the product…", async () => {
      const r = await post<{ productMask: ProductMask; fallback: boolean; error?: string }>("/api/extract-product", {
        sourceImage: src.url, width: src.w, height: src.h, region: s.region,
      });
      const productCutout = await cutoutFromPolygon(src.url, src.w, src.h, r.productMask);
      patch({ productMask: r.productMask, productCutout, maskFallback: r.fallback ? r.error ?? "segmentation failed" : undefined });
    });
  }

  const poly = s.productMask && src
    ? s.productMask.polygon.map((p) => `${p.x * src.w},${p.y * src.h}`).join(" ")
    : undefined;

  return (
    <div className="grid2">
      <Panel title="Product photo" tag="r1 · r2">
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const img = await normalizeUpload(f);
          patch({ sourceImage: img, region: undefined, productCutout: undefined, productMask: undefined, maskFallback: undefined });
        }} />
        {src ? (
          <>
            <p className="hint">Drag a box around the product.</p>
            <BoxSelect src={src.url} naturalW={src.w} naturalH={src.h} value={s.region}
              onChange={(region) => patch({ region })}
              overlay={poly && <polygon points={poly} className="maskpoly" />} />
            <div className="row">
              <button className="primary" disabled={!s.region || !!task.busy} onClick={extract}>
                {s.productCutout ? "Re-extract product" : "Extract product"}
              </button>
            </div>
            <Status {...task} />
          </>
        ) : <p className="hint">Upload a photo that shows your product.</p>}
      </Panel>

      <div className="stack">
        <Panel title="Extracted product" tag="r3 · r4">
          {s.productCutout ? (
            <>
              {s.maskFallback && <div className="status error">Segmentation failed, using the rectangle you drew. ({s.maskFallback.slice(0, 160)})</div>}
              <div className="checker"><img src={s.productCutout.url} alt="product cut-out" /></div>
              <p className="hint">{s.productMask?.polygon.length}-point outline · {s.productCutout.w}×{s.productCutout.h}px</p>
              <button className="primary" onClick={next}>Continue to brief →</button>
            </>
          ) : <p className="hint">The cut-out appears here.</p>}
        </Panel>
        {s.productCutout && s.productMask && <CropTool cutout={s.productCutout} mask={s.productMask} />}
      </div>
    </div>
  );
}
