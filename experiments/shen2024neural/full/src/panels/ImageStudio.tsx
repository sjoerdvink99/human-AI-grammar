// Image Studio for a text_image: P8 (segments → plane), P9 assets, P10 inpaint, P11 outpaint, P12 variation,
// P13 style, P14 to sketch, P15 contours, P17 depth layers.
import { useMemo, useRef, useState } from 'react';
import { generate, useApp } from '../store';
import type { GalleryImage, Vec2 } from '../types';
import { svgToDataUrl } from '../tools/svgTools';
import { depthLayers, extractAssets, imageOp, inpaint, inpaintMask, outpaint } from '../workflows';

export function ImageStudio({ img, onClose }: { img: GalleryImage; onClose(): void }) {
  const app = useApp();
  const [region, setRegion] = useState<Vec2[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [style, setStyle] = useState('');
  const [factor, setFactor] = useState(1.5);
  const [layers, setLayers] = useState(3);
  const svgRef = useRef<SVGSVGElement>(null);
  const hasRegion = region.length >= 3;
  const maskPreview = useMemo(() => (hasRegion ? inpaintMask(img, region).png : null), [hasRegion, region, img]);

  const toImg = (e: React.PointerEvent): Vec2 => {
    const r = svgRef.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * img.width, ((e.clientY - r.top) / r.height) * img.height];
  };

  const children = app.gallery.filter((g) => g.parentId === img.id);

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal studio-modal" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>
            Image Studio · {img.label} <small>{img.op}</small>
          </h2>
          <button onClick={onClose}>✕</button>
        </header>
        <div className="studio">
          <div className="studio-canvas">
            <div className="img-wrap" style={{ aspectRatio: `${img.width}/${img.height}` }}>
              <img src={svgToDataUrl(img.svg)} />
              <svg
                ref={svgRef}
                viewBox={`0 0 ${img.width} ${img.height}`}
                onPointerDown={(e) => {
                  (e.target as Element).setPointerCapture(e.pointerId);
                  setDrawing(true);
                  setRegion([toImg(e)]);
                }}
                onPointerMove={(e) => {
                  if (!drawing) return;
                  const p = toImg(e);
                  setRegion((r) => {
                    const l = r[r.length - 1];
                    return Math.hypot(p[0] - l[0], p[1] - l[1]) > 4 ? [...r, p] : r;
                  });
                }}
                onPointerUp={() => setDrawing(false)}
              >
                {region.length > 1 && <polygon points={region.map((p) => p.join(',')).join(' ')} className={drawing ? 'lasso drawing' : 'lasso'} />}
              </svg>
            </div>
            <p className="muted">
              Drag on the image to mark a region (lasso) — used as <i>region</i> (P8, P9) or <i>inpaint_region</i> (P10).{' '}
              {hasRegion && <button onClick={() => setRegion([])}>Clear region</button>}
            </p>
            {children.length > 0 && (
              <div className="children">
                <b>Derived:</b>{' '}
                {children.map((c) => (
                  <img key={c.id} title={`${c.label} · ${c.op}`} src={svgToDataUrl(c.svg)} className="checker" onClick={() => c.kind === 'text_image' && app.openStudio(c.id)} />
                ))}
              </div>
            )}
          </div>
          <div className="studio-side">
            <h3>Marked region</h3>
            <button
              disabled={!hasRegion || !app.scene.canvases.length}
              onClick={() => {
                app.startPick({ kind: 'segments', imageId: img.id, region });
                onClose();
              }}
              title="P8: [human select] region + plane → [model_3 extract] → [tool select] → [tool translate]"
            >
              Project marked object onto plane…
            </button>
            <button
              disabled={!hasRegion}
              onClick={() => generate(app, `P9 extract assets from ${img.label}`, () => extractAssets(img, region))}
              title="P9: [model_3 extract] → [tool select]"
            >
              Extract assets
            </button>
            <div className="row">
              <button disabled={!hasRegion} onClick={() => generate(app, `P10 inpaint ${img.label}`, async () => [await inpaint(img, region)])} title="P10: [tool translate] mask → [model_1 modify]~">
                Inpaint region
              </button>
              {maskPreview && <img className="mask-thumb" src={maskPreview} title="inpaint_mask" />}
            </div>

            <h3>Whole image</h3>
            <div className="row">
              <button onClick={() => generate(app, `P11 outpaint ${img.label}`, async () => [await outpaint(img, factor)])} title="P11: [model_4 expand]~">
                Outpaint
              </button>
              <select value={factor} onChange={(e) => setFactor(+e.target.value)}>
                <option value={1.25}>×1.25</option>
                <option value={1.5}>×1.5</option>
                <option value={2}>×2</option>
              </select>
            </div>
            <button onClick={() => generate(app, `P12 variation of ${img.label}`, async () => [await imageOp(img, 'variation')])} title="P12: [model_2 modify]~">
              Variation (same colours)
            </button>
            <textarea rows={2} placeholder="style_prompt — e.g. watercolour, Art Nouveau poster, film noir" value={style} onChange={(e) => setStyle(e.target.value)} />
            <button disabled={!style.trim()} onClick={() => generate(app, `P13 style “${style.slice(0, 30)}” on ${img.label}`, async () => [await imageOp(img, 'style', style)])} title="P13: [human specify] → [model_1 modify]~">
              Transfer style
            </button>
            <div className="row">
              <button onClick={() => generate(app, `P14 image → sketch (${img.label})`, async () => [await imageOp(img, 'to-sketch')])} title="P14: [model_7 translate]~">
                To sketch
              </button>
              <button onClick={() => generate(app, `P15 contours (${img.label})`, async () => [await imageOp(img, 'contours')])} title="P15: [model_8 extract]">
                Contours
              </button>
            </div>
            <div className="row">
              <label>
                Layers <input type="number" min={2} max={6} value={layers} onChange={(e) => setLayers(Math.max(2, Math.min(6, +e.target.value)))} />
              </label>
              <button
                onClick={() =>
                  generate(app, `P17 depth layers ×${layers} (${img.label})`, async () => {
                    const r = await depthLayers(img, layers);
                    return [r.depthMap, ...r.layers];
                  })
                }
                title="P17: [human specify] → [model_5 extract] → [tool assign]"
              >
                Split into depth layers
              </button>
            </div>
            <p className="muted">Results appear in the gallery (right). Jobs run in the background — you can close this window.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
