// Process 1, steps 1–2: photo → [human select] click → [model_1 extract] found_object + object_mask,
// then the user positions the object on the paper.
import { useEffect, useRef, useState } from 'react';
import { downstreamOf, useStore } from '../state.ts';
import { cropMask, maskBBox, segmentObject, type Mask } from '../lib/segment.ts';
import { cutout, loadImage, makeCanvas, normalizePhoto, readFileAsDataUrl } from '../lib/canvas.ts';
import { SketchEditor } from '../components/SketchEditor.tsx';
import { CANVAS_H, CANVAS_W, type Box } from '../types.ts';
import { Section } from '../components/ui.tsx';

export function defaultObjectBox(aspect: number): Box {
  // Object fills ~45% of the paper height, centred, aspect preserved in pixel space.
  let h = 0.45;
  let w = (h * CANVAS_H * aspect) / CANVAS_W;
  if (w > 0.6) {
    w = 0.6;
    h = (w * CANVAS_W) / aspect / CANVAS_H;
  }
  return { id: 'object', label: 'found object', kind: 'object', x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

export function PhotoStep({ next }: { next: () => void }) {
  const { s, patch } = useStore();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgData = useRef<ImageData | null>(null);
  const [tolerance, setTolerance] = useState(38);
  const [mask, setMask] = useState<Mask | null>(s.object_mask);
  const [lastClick, setLastClick] = useState<{ x: number; y: number; mode: 'replace' | 'add' | 'subtract' } | null>(null);

  // Draw the photo + mask overlay.
  useEffect(() => {
    if (!s.photo) return;
    let cancelled = false;
    loadImage(s.photo).then((img) => {
      if (cancelled || !canvasRef.current) return;
      const c = canvasRef.current;
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);
      imgData.current = ctx.getImageData(0, 0, img.width, img.height);
      if (mask) {
        const overlay = ctx.createImageData(img.width, img.height);
        for (let i = 0; i < mask.data.length; i++) {
          if (mask.data[i]) {
            overlay.data[i * 4] = 43;
            overlay.data[i * 4 + 1] = 95;
            overlay.data[i * 4 + 2] = 184;
            overlay.data[i * 4 + 3] = 120;
          }
        }
        const [oc, octx] = makeCanvas(img.width, img.height);
        octx.putImageData(overlay, 0, 0);
        ctx.drawImage(oc, 0, 0);
      }
      if (s.click) {
        ctx.fillStyle = '#ff3b6b';
        ctx.beginPath();
        ctx.arc(s.click.x, s.click.y, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [s.photo, mask, s.click]);

  async function onFile(f: File | undefined) {
    if (!f) return;
    const photo = await normalizePhoto(await readFileAsDataUrl(f));
    setMask(null);
    setLastClick(null);
    patch({
      photo,
      click: null,
      object_mask: null,
      object_mask_crop: null,
      found_object: null,
      object_box: null,
      ...downstreamOf.found_object(),
    });
  }

  // [human select] click → [model_1 extract]
  function segment(x: number, y: number, mode: 'replace' | 'add' | 'subtract', tol = tolerance) {
    if (!imgData.current) return;
    const m = segmentObject(imgData.current, { x, y }, tol, mask, mode);
    setMask(m);
    setLastClick({ x, y, mode });
    patch({ click: { x, y } });
  }

  function onCanvasClick(e: React.MouseEvent<HTMLCanvasElement>) {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * c.width;
    const y = ((e.clientY - r.top) / r.height) * c.height;
    segment(x, y, e.shiftKey ? 'add' : e.altKey ? 'subtract' : 'replace');
  }

  async function useObject() {
    if (!mask || !s.photo) return;
    const bbox = maskBBox(mask);
    if (!bbox || bbox.w < 8 || bbox.h < 8) return;
    const found_object = await cutout(s.photo, mask, bbox);
    const aspect = bbox.w / bbox.h;
    patch({
      object_mask: mask,
      object_mask_crop: cropMask(mask, bbox),
      found_object,
      found_object_aspect: aspect,
      object_box: defaultObjectBox(aspect),
      ...downstreamOf.found_object(),
    });
  }

  const area = mask ? mask.data.reduce((a, b) => a + b, 0) / mask.data.length : 0;

  return (
    <div className="step">
      <Section title="1 · Photograph an everyday object">
        <label className="file">
          <input type="file" accept="image/*" onChange={(e) => onFile(e.target.files?.[0])} />
          {s.photo ? 'Replace photo' : 'Upload photo'}
        </label>
        {!s.photo && <p className="muted">Take a photo of a single object (a leaf, a clip, a bottle cap…) on a plain background.</p>}
      </Section>

      {s.photo && (
        <div className="two-col">
          <Section title="2 · Click the object">
            <p className="muted small">
              Click selects · <kbd>Shift</kbd>+click adds a region · <kbd>Alt</kbd>+click removes one
            </p>
            <canvas ref={canvasRef} className="photo" onClick={onCanvasClick} />
            <div className="row">
              <label>
                Sensitivity{' '}
                <input
                  type="range"
                  min={10}
                  max={90}
                  value={tolerance}
                  onChange={(e) => setTolerance(Number(e.target.value))}
                  onPointerUp={() => lastClick && lastClick.mode === 'replace' && segment(lastClick.x, lastClick.y, 'replace')}
                />
              </label>
              {mask && <span className="muted small">{(area * 100).toFixed(1)}% of photo</span>}
              <button className="primary" disabled={!mask || area < 0.0005} onClick={useObject}>
                Cut out object
              </button>
            </div>
          </Section>

          <Section title="3 · Position it on the paper">
            {s.found_object && s.object_box ? (
              <>
                <p className="muted small">Drag to move, drag the corner to scale. This is where the real object will lie.</p>
                <SketchEditor
                  found_object={s.found_object}
                  layout={[s.object_box]}
                  lockAspect={s.found_object_aspect}
                  onLayoutChange={(l) => patch({ object_box: l[0], ...(s.layout ? { layout: s.layout.map((b) => (b.kind === 'object' ? l[0] : b)) } : {}) })}
                />
                <div className="row end">
                  <button className="primary" onClick={next}>
                    Find ideas →
                  </button>
                </div>
              </>
            ) : (
              <p className="muted">Cut out the object first.</p>
            )}
          </Section>
        </div>
      )}
    </div>
  );
}
