// Process 5 — tool_2 extract (r3 + r4 → r29), human select (r30), tool_2 translate (→ r31).
import { useEffect, useState } from "react";
import type { Box, ProductMask } from "../../shared/schemas.ts";
import { BoxSelect, Panel } from "../components.tsx";
import { download, extractGeometry, renderCrop, type ProductGeometry } from "../lib/canvas.ts";
import type { ProductCutout } from "../state.ts";

export function CropTool({ cutout, mask }: { cutout: ProductCutout; mask: ProductMask }) {
  const [geometry, setGeometry] = useState<ProductGeometry>();   // r29
  const [crop, setCrop] = useState<Box>();                        // r30
  const [crops, setCrops] = useState<string[]>([]);               // r31 (each render)

  useEffect(() => { extractGeometry(cutout, mask).then(setGeometry); setCrop(undefined); }, [cutout, mask]);

  const overlay = geometry && (
    <>
      <polygon points={geometry.contour.map((p) => `${p.x},${p.y}`).join(" ")} className="maskpoly" />
      <rect x={geometry.bbox.x} y={geometry.bbox.y} width={geometry.bbox.w} height={geometry.bbox.h} className="bbox" />
      <circle cx={geometry.centroid.x} cy={geometry.centroid.y} r={Math.max(cutout.w, cutout.h) / 80} className="centroid" />
    </>
  );

  return (
    <Panel title="Detail crops" tag="Process 5 · r29 → r31">
      {geometry ? (
        <>
          <p className="hint">Outline, bounding box and centre of the product. Drag a region to crop a detail.</p>
          <BoxSelect src={cutout.url} naturalW={cutout.w} naturalH={cutout.h} value={crop} onChange={setCrop} overlay={overlay} maxH={260} />
          <div className="row">
            <button onClick={() => setCrop(geometry.bbox)}>Select whole product</button>
            <button className="primary" disabled={!crop} onClick={async () => crop && setCrops([await renderCrop(cutout, crop), ...crops])}>Render crop</button>
          </div>
          <div className="thumbs">
            {crops.map((c, i) => (
              <figure key={i} className="checker small"><img src={c} alt="detail crop" />
                <button onClick={() => download(c, `detail-${crops.length - i}.png`)}>Download</button></figure>
            ))}
          </div>
        </>
      ) : <p className="hint">Measuring product…</p>}
    </Panel>
  );
}
