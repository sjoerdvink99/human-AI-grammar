import { useEffect, useMemo, useRef, useState } from 'react';
import type { Colormap, Curve } from '../types';
import { clipToGamut, gamutExcess, labToHex, labToRgb } from '../lib/color';
import { curveLabs, sampleLabs } from '../lib/colormap';
import { Gradient } from './Gradient';

const AB = 260; // a*b* plane size in px
const AB_RANGE = 110; // ±a*, ±b*
const LW = 420, LH = 260, PAD = 28;

type DragState = { idx: number; view: 'ab' | 'l' } | null;

/**
 * P5 [human modify]: drag control points in a colour-space projection.
 * The edited curve (selected_curve_3) is a local draft; the gradient above keeps showing
 * selected_colormap_2 until the tool re-optimises on release.
 */
export function ControlPointEditor({ curve, colormap, busy, onCommit }: { curve: Curve; colormap: Colormap; busy: boolean; onCommit: (edited: Curve, idx: number[]) => void }) {
  const [draft, setDraft] = useState<Curve>(curve);
  const [edited, setEdited] = useState<Set<number>>(new Set());
  const [drag, setDrag] = useState<DragState>(null);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    setDraft(curve);
    setEdited(new Set());
  }, [curve]);

  const labs = curveLabs(draft);
  const dense = useMemo(() => Array.from({ length: 80 }, (_, i) => sampleLabs(curveLabs(draft), i / 79)), [draft]);
  const meanL = labs.reduce((s, l) => s + l[0], 0) / labs.length;

  // background: in-gamut colours of the a*b* plane at the curve's mean lightness
  const bgRef = useRef<HTMLCanvasElement>(null);
  const bgL = Math.round(meanL / 5) * 5;
  useEffect(() => {
    const cv = bgRef.current;
    if (!cv) return;
    const n = 88;
    cv.width = n;
    cv.height = n;
    const ctx = cv.getContext('2d')!;
    const img = ctx.createImageData(n, n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const a = ((x + 0.5) / n) * 2 * AB_RANGE - AB_RANGE;
        const b = AB_RANGE - ((y + 0.5) / n) * 2 * AB_RANGE;
        const k = (y * n + x) * 4;
        if (gamutExcess([bgL, a, b]) > 1e-4) {
          img.data[k + 3] = 0;
          continue;
        }
        const rgb = labToRgb([bgL, a, b]);
        img.data[k] = rgb[0] * 255;
        img.data[k + 1] = rgb[1] * 255;
        img.data[k + 2] = rgb[2] * 255;
        img.data[k + 3] = 110;
      }
    ctx.putImageData(img, 0, 0);
  }, [bgL]);

  const abX = (a: number) => ((a + AB_RANGE) / (2 * AB_RANGE)) * AB;
  const abY = (b: number) => ((AB_RANGE - b) / (2 * AB_RANGE)) * AB;
  const lX = (t: number) => PAD + t * (LW - PAD - 8);
  const lY = (L: number) => 8 + ((100 - L) / 100) * (LH - 8 - PAD);

  const svgPoint = (e: React.PointerEvent, svg: SVGSVGElement) => {
    const r = svg.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * svg.viewBox.baseVal.width, ((e.clientY - r.top) / r.height) * svg.viewBox.baseVal.height];
  };

  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drag) return;
    const [x, y] = svgPoint(e, e.currentTarget);
    const pts = draft.points.map((p) => ({ ...p }));
    const p = pts[drag.idx];
    if (drag.view === 'ab') {
      const a = (x / AB) * 2 * AB_RANGE - AB_RANGE;
      const b = AB_RANGE - (y / AB) * 2 * AB_RANGE;
      const c = clipToGamut([p.L, a, b]);
      p.a = c[1];
      p.b = c[2];
    } else {
      const L = Math.min(100, Math.max(0, 100 - ((y - 8) / (LH - 8 - PAD)) * 100));
      const c = clipToGamut([L, p.a, p.b]);
      p.L = c[0];
      p.a = c[1];
      p.b = c[2];
    }
    setDraft({ points: pts });
    setEdited((s) => new Set(s).add(drag.idx));
  };

  const release = () => {
    if (!drag) return;
    setDrag(null);
    if (edited.size) onCommit(draft, [...edited].sort((a, b) => a - b));
  };

  const start = (idx: number, view: 'ab' | 'l') => (e: React.PointerEvent) => {
    if (busy) return;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    setDrag({ idx, view });
  };

  const draftPath = dense.map((l, i) => `${i ? 'L' : 'M'}${abX(l[1]).toFixed(1)},${abY(l[2]).toFixed(1)}`).join(' ');
  const lPath = dense.map((l, i) => `${i ? 'L' : 'M'}${lX(i / 79).toFixed(1)},${lY(l[0]).toFixed(1)}`).join(' ');
  const dirty = edited.size > 0;

  return (
    <div className="cp-editor">
      <figure>
        <figcaption>a*b* plane (hue / chroma), background at L*={bgL}</figcaption>
        <div className="ab-wrap" style={{ width: AB, height: AB }}>
          <canvas ref={bgRef} style={{ width: AB, height: AB }} />
          <svg viewBox={`0 0 ${AB} ${AB}`} width={AB} height={AB} onPointerMove={move} onPointerUp={release} onPointerCancel={release}>
            <line x1={AB / 2} y1={0} x2={AB / 2} y2={AB} className="axis" />
            <line x1={0} y1={AB / 2} x2={AB} y2={AB / 2} className="axis" />
            <text x={AB - 4} y={AB / 2 - 4} textAnchor="end" className="axis-label">+a*</text>
            <text x={AB / 2 + 4} y={12} className="axis-label">+b*</text>
            <path d={draftPath} className="curve-path" />
            {labs.map((l, i) => (
              <g key={i} className={`cp ${hover === i ? 'hov' : ''} ${edited.has(i) ? 'edited' : ''}`} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
                <circle cx={abX(l[1])} cy={abY(l[2])} r={14} className="hit" onPointerDown={start(i, 'ab')} />
                <circle cx={abX(l[1])} cy={abY(l[2])} r={7} fill={labToHex(l)} className="dot" />
                <text x={abX(l[1]) + 9} y={abY(l[2]) - 8} className="cp-num">{i + 1}</text>
              </g>
            ))}
          </svg>
        </div>
      </figure>
      <figure>
        <figcaption>Lightness L* along the scale</figcaption>
        <svg viewBox={`0 0 ${LW} ${LH}`} width={LW} height={LH} onPointerMove={move} onPointerUp={release} onPointerCancel={release} className="l-chart">
          {[0, 25, 50, 75, 100].map((L) => (
            <g key={L}>
              <line x1={PAD} x2={LW - 8} y1={lY(L)} y2={lY(L)} className="grid" />
              <text x={PAD - 4} y={lY(L) + 4} textAnchor="end" className="axis-label">{L}</text>
            </g>
          ))}
          <path d={lPath} className="curve-path" />
          {labs.map((l, i) => (
            <g key={i} className={`cp ${hover === i ? 'hov' : ''} ${edited.has(i) ? 'edited' : ''}`} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              <circle cx={lX(draft.points[i].t)} cy={lY(l[0])} r={14} className="hit" onPointerDown={start(i, 'l')} />
              <circle cx={lX(draft.points[i].t)} cy={lY(l[0])} r={7} fill={labToHex(l)} className="dot" />
              <text x={lX(draft.points[i].t)} y={lY(l[0]) - 11} textAnchor="middle" className="cp-num">{i + 1}</text>
            </g>
          ))}
          <foreignObject x={PAD} y={LH - PAD + 6} width={LW - PAD - 8} height={14}>
            <Gradient colormap={colormap} height={12} />
          </foreignObject>
        </svg>
      </figure>
      <table className="cp-table">
        <caption>{dirty ? 'Edited curve (draft)' : 'Control points'}</caption>
        <thead><tr><th>#</th><th>t</th><th>L*</th><th>a*</th><th>b*</th><th></th></tr></thead>
        <tbody>
          {draft.points.map((p, i) => (
            <tr key={i} className={hover === i ? 'hov' : ''} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              <td>{i + 1}</td><td>{p.t.toFixed(2)}</td><td>{p.L.toFixed(1)}</td><td>{p.a.toFixed(1)}</td><td>{p.b.toFixed(1)}</td>
              <td><span className="chip" style={{ background: labToHex(clipToGamut([p.L, p.a, p.b])) }} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
