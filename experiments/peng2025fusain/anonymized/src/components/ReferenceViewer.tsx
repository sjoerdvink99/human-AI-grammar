/**
 * Works on one reference image from r2*.
 *  P2: [human select] r4 -> [tool_1 extract] r5 -> [human compose] into r3
 *  P3: [human select] r6 -> [tool_2 extract] r7* -> [human select] r8 -> [human modify] r3
 *  P4: [human select] r9 -> [tool_1 extract] r10 -> [human modify] r3 (texture brush)
 */
import { useEffect, useRef, useState } from "react";
import type { ReferenceImage } from "../state";
import { cropRegion } from "../tools/extract";
import { normRect, type Rect } from "../tools/raster";
import { segmentRegion, type Segment } from "../tools/segment";

export type ExtractMode = "crop" | "segment" | "texture";

interface Props {
  image: ReferenceImage;
  /** P2 human compose */
  onCompose: (piece: { dataUrl: string; w: number; h: number; name: string }) => void;
  /** P3 human modify with r8 */
  onAddSegment: (piece: { dataUrl: string; w: number; h: number; name: string }) => void;
  /** P4: hand r10 to the texture brush */
  onTexture: (dataUrl: string) => void;
}

export default function ReferenceViewer({ image, onCompose, onAddSegment, onTexture }: Props) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [mode, setMode] = useState<ExtractMode>("crop");
  const [sel, setSel] = useState<Rect | null>(null); // r4 / r6 / r9 in natural pixels
  const [draft, setDraft] = useState<{ a: { x: number; y: number }; b: { x: number; y: number } } | null>(null);
  const [crop, setCrop] = useState<{ dataUrl: string; w: number; h: number } | null>(null); // r5 / r10
  const [segments, setSegments] = useState<Segment[] | null>(null); // r7*
  const [picked, setPicked] = useState<string | null>(null); // r8
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setSel(null);
    setCrop(null);
    setSegments(null);
    setPicked(null);
    setErr(null);
  }, [image.src, mode]);

  const toNatural = (e: React.PointerEvent) => {
    const el = imgRef.current!;
    const r = el.getBoundingClientRect();
    const x = Math.min(Math.max(e.clientX - r.left, 0), r.width);
    const y = Math.min(Math.max(e.clientY - r.top, 0), r.height);
    return { x: (x / r.width) * el.naturalWidth, y: (y / r.height) * el.naturalHeight };
  };

  async function runTool(rect: Rect) {
    setBusy(true);
    setErr(null);
    try {
      if (mode === "segment") {
        const segs = await segmentRegion(image.src, rect);
        setSegments(segs);
        setPicked(segs[0]?.id ?? null);
      } else setCrop(await cropRegion(image.src, rect));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const onDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture(e.pointerId);
    const q = toNatural(e);
    setDraft({ a: q, b: q });
  };
  const onMove = (e: React.PointerEvent) => draft && setDraft({ ...draft, b: toNatural(e) });
  const onUp = () => {
    if (!draft) return;
    const r = normRect(draft.a, draft.b);
    setDraft(null);
    if (r.w < 4 || r.h < 4) return;
    setSel(r);
    setCrop(null);
    setSegments(null);
    void runTool(r);
  };

  const shownRect = draft ? normRect(draft.a, draft.b) : sel;
  const el = imgRef.current;
  const pct = (v: number, total: number) => `${(v / total) * 100}%`;

  return (
    <div className="ref-viewer">
      <div className="seg-toggle" role="radiogroup" aria-label="Extraction mode">
        {(
          [
            ["crop", "Crop piece"],
            ["segment", "Segment objects"],
            ["texture", "Sample texture"],
          ] as const
        ).map(([m, label]) => (
          <button key={m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>
            {label}
          </button>
        ))}
      </div>
      <p className="hint">Drag a rectangle on the image.</p>
      <div className="ref-stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
        <img ref={imgRef} src={image.src} alt={image.title} draggable={false} crossOrigin="anonymous" />
        {shownRect && el && el.naturalWidth > 0 && (
          <div
            className="ref-sel"
            style={{
              left: pct(shownRect.x, el.naturalWidth),
              top: pct(shownRect.y, el.naturalHeight),
              width: pct(shownRect.w, el.naturalWidth),
              height: pct(shownRect.h, el.naturalHeight),
            }}
          />
        )}
      </div>
      <div className="ref-meta">
        {image.title}
        {image.creator && ` · ${image.creator}`}
        {image.license && ` · ${image.license.toUpperCase()}`}
        {image.sourceUrl && (
          <>
            {" · "}
            <a href={image.sourceUrl} target="_blank" rel="noreferrer">
              source
            </a>
          </>
        )}
      </div>

      {busy && <p className="status">Extracting…</p>}
      {err && <p className="error">{err}</p>}

      {crop && mode === "crop" && (
        <div className="extract-result">
          <img src={crop.dataUrl} alt="cropped piece" className="checker" />
          <button className="primary" onClick={() => onCompose({ ...crop, name: `piece of ${image.title}` })}>
            Place on canvas
          </button>
        </div>
      )}

      {crop && mode === "texture" && (
        <div className="extract-result">
          <div className="swatch" style={{ backgroundImage: `url(${crop.dataUrl})` }} />
          <button className="primary" onClick={() => onTexture(crop.dataUrl)}>
            Paint with this texture
          </button>
        </div>
      )}

      {segments && mode === "segment" && (
        <div className="extract-result">
          {segments.length === 0 && <p className="hint">No segments found; try a larger region.</p>}
          <div className="segments">
            {segments.map((s) => (
              <button
                key={s.id}
                className={`segment checker ${picked === s.id ? "on" : ""}`}
                onClick={() => setPicked(s.id)}
                title={`${Math.round(s.coverage * 100)}% of region`}
              >
                <img src={s.dataUrl} alt="segment" />
                <span className="dot" style={{ background: s.color }} />
              </button>
            ))}
          </div>
          {picked && (
            <button
              className="primary"
              onClick={() => {
                const s = segments.find((x) => x.id === picked)!;
                onAddSegment({ dataUrl: s.dataUrl, w: s.w, h: s.h, name: `segment of ${image.title}` });
              }}
            >
              Add selected segment to canvas
            </button>
          )}
        </div>
      )}
    </div>
  );
}
