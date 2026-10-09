// Renderer for the declarative 3D urban map specification (vis_map nodes).
// Drag to rotate (horizontal) and tilt (vertical); scroll to zoom.
import { useEffect, useMemo, useRef, useState } from 'react';

interface Layer {
  kind: 'points' | 'columns' | 'heatmap';
  lat: string;
  lon: string;
  height?: string;
  color?: string;
  radius?: number;
  colorScheme?: string;
}
export interface UrbanMapSpec {
  type: 'urban_map';
  title?: string;
  view?: { pitch?: number; bearing?: number };
  layers: Layer[];
  data: Record<string, unknown>[];
}

const SCHEMES: Record<string, [number, number, number][]> = {
  viridis: [[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]],
  reds: [[254, 229, 217], [252, 146, 114], [222, 45, 38], [165, 15, 21]],
  blues: [[222, 235, 247], [107, 174, 214], [33, 113, 181], [8, 48, 107]],
  greens: [[229, 245, 224], [116, 196, 118], [35, 139, 69], [0, 68, 27]],
};
const CATEGORY = ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac'];

function ramp(scheme: string, t: number): string {
  const s = SCHEMES[scheme] ?? SCHEMES.viridis;
  const x = Math.max(0, Math.min(1, t)) * (s.length - 1);
  const i = Math.min(s.length - 2, Math.floor(x));
  const f = x - i;
  const c = s[i].map((v, k) => Math.round(v + (s[i + 1][k] - v) * f));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

export function UrbanMap({ spec, height = 360 }: { spec: UrbanMapSpec; height?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState({ pitch: spec.view?.pitch ?? 45, bearing: spec.view?.bearing ?? 0, zoom: 1 });
  const drag = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setView({ pitch: spec.view?.pitch ?? 45, bearing: spec.view?.bearing ?? 0, zoom: 1 });
  }, [spec]);

  // Pre-compute local metric coordinates and color/height scales.
  const prepared = useMemo(() => {
    const rows = spec.data ?? [];
    let lat0 = 0, lon0 = 0, n = 0;
    for (const l of spec.layers) for (const r of rows) {
      const la = Number(r[l.lat]), lo = Number(r[l.lon]);
      if (Number.isFinite(la) && Number.isFinite(lo)) { lat0 += la; lon0 += lo; n++; }
    }
    lat0 /= n || 1; lon0 /= n || 1;
    const k = Math.cos((lat0 * Math.PI) / 180);
    let extent = 1;
    const layers = spec.layers.map((l, li) => {
      const items: { x: number; y: number; h: number; color: string; row: Record<string, unknown> }[] = [];
      const hs = l.height ? rows.map((r) => Number(r[l.height!])).filter(Number.isFinite) : [];
      const hMax = hs.length ? Math.max(...hs) : 1;
      const colorVals = l.color ? rows.map((r) => r[l.color!]) : [];
      const numeric = colorVals.length > 0 && colorVals.every((v) => v === null || Number.isFinite(Number(v)));
      const nums = numeric ? colorVals.map(Number).filter(Number.isFinite) : [];
      const cMin = nums.length ? Math.min(...nums) : 0, cMax = nums.length ? Math.max(...nums) : 1;
      const cats = numeric ? [] : [...new Set(colorVals.map(String))];
      for (const r of rows) {
        const la = Number(r[l.lat]), lo = Number(r[l.lon]);
        if (!Number.isFinite(la) || !Number.isFinite(lo)) continue;
        const x = (lo - lon0) * 111320 * k, y = (la - lat0) * 110540;
        extent = Math.max(extent, Math.abs(x), Math.abs(y));
        let color = li === 0 ? '#3b82f6' : CATEGORY[li % CATEGORY.length];
        if (l.color) {
          const v = r[l.color];
          color = numeric ? ramp(l.colorScheme ?? 'viridis', (Number(v) - cMin) / (cMax - cMin || 1)) : CATEGORY[cats.indexOf(String(v)) % CATEGORY.length];
        }
        items.push({ x, y, h: l.height ? Number(r[l.height]) / hMax || 0 : 0, color, row: r });
      }
      return { layer: l, items, legend: l.color ? (numeric ? { kind: 'numeric' as const, min: cMin, max: cMax } : { kind: 'cat' as const, cats: cats.slice(0, 10) }) : null };
    });
    return { layers, extent };
  }, [spec]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const W = canvas.clientWidth, H = height;
    canvas.width = W * dpr; canvas.height = H * dpr;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, W, H);
    const scale = (Math.min(W, H) / 2 / prepared.extent) * 0.9 * view.zoom;
    const b = (view.bearing * Math.PI) / 180, p = (view.pitch * Math.PI) / 180;
    const cb = Math.cos(b), sb = Math.sin(b), cp = Math.cos(p), sp = Math.sin(p);
    const maxColPx = H * 0.35;
    const project = (x: number, y: number, z = 0) => {
      const rx = x * cb - y * sb, ry = x * sb + y * cb;
      return { sx: W / 2 + rx * scale, sy: H / 2 + 20 - (ry * scale * cp + z * sp), depth: ry };
    };
    // ground grid
    ctx.strokeStyle = 'rgba(148,163,184,0.15)';
    ctx.lineWidth = 1;
    const g = prepared.extent * 1.1, step = g / 5;
    for (let v = -g; v <= g + 1e-6; v += step) {
      const a = project(v, -g), c = project(v, g), d = project(-g, v), e = project(g, v);
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(c.sx, c.sy); ctx.moveTo(d.sx, d.sy); ctx.lineTo(e.sx, e.sy); ctx.stroke();
    }
    for (const { layer, items } of prepared.layers) {
      const rPx = Math.max(1.5, (layer.radius ?? 30) * scale);
      if (layer.kind === 'heatmap') {
        ctx.globalCompositeOperation = 'lighter';
        for (const it of items) {
          const q = project(it.x, it.y);
          const r = rPx * 4;
          const grad = ctx.createRadialGradient(q.sx, q.sy, 0, q.sx, q.sy, r);
          grad.addColorStop(0, 'rgba(255,120,40,0.18)');
          grad.addColorStop(1, 'rgba(255,120,40,0)');
          ctx.fillStyle = grad;
          ctx.fillRect(q.sx - r, q.sy - r, 2 * r, 2 * r);
        }
        ctx.globalCompositeOperation = 'source-over';
        continue;
      }
      const sorted = items.map((it) => ({ it, q: project(it.x, it.y) })).sort((a, c) => c.q.depth - a.q.depth);
      for (const { it, q } of sorted) {
        if (layer.kind === 'columns') {
          const hPx = it.h * maxColPx * sp;
          const w = Math.max(4, rPx);
          ctx.fillStyle = it.color;
          ctx.globalAlpha = 0.9;
          ctx.fillRect(q.sx - w / 2, q.sy - hPx, w, hPx || 1);
          ctx.globalAlpha = 1;
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          ctx.fillRect(q.sx - w / 2, q.sy - hPx - Math.max(1, w * cp * 0.5), w, Math.max(1, w * cp * 0.5));
        } else {
          ctx.beginPath();
          ctx.fillStyle = it.color;
          ctx.globalAlpha = 0.8;
          ctx.ellipse(q.sx, q.sy, rPx, Math.max(1, rPx * cp), 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }
    }
    // north arrow
    const n0 = { sx: W - 30, sy: 34 };
    ctx.strokeStyle = '#e2e8f0';
    ctx.beginPath(); ctx.moveTo(n0.sx, n0.sy); ctx.lineTo(n0.sx - 14 * sb, n0.sy - 14 * cb * cp); ctx.stroke();
    ctx.fillStyle = '#e2e8f0'; ctx.font = '10px sans-serif'; ctx.fillText('N', n0.sx - 18 * sb - 3, n0.sy - 18 * cb * cp);
  }, [prepared, view, height]);

  return (
    <div className="urban-map">
      {spec.title && <div className="map-title">{spec.title}</div>}
      <canvas
        ref={canvasRef}
        style={{ width: '100%', height, cursor: 'grab', display: 'block', borderRadius: 6 }}
        onMouseDown={(e) => (drag.current = { x: e.clientX, y: e.clientY })}
        onMouseUp={() => (drag.current = null)}
        onMouseLeave={() => (drag.current = null)}
        onMouseMove={(e) => {
          if (!drag.current) return;
          const dx = e.clientX - drag.current.x, dy = e.clientY - drag.current.y;
          drag.current = { x: e.clientX, y: e.clientY };
          setView((v) => ({ ...v, bearing: v.bearing + dx * 0.4, pitch: Math.max(0, Math.min(70, v.pitch - dy * 0.3)) }));
        }}
        onWheel={(e) => setView((v) => ({ ...v, zoom: Math.max(0.3, Math.min(12, v.zoom * (e.deltaY < 0 ? 1.1 : 0.9))) }))}
      />
      <div className="map-legend">
        {prepared.layers.map(({ layer, items, legend }, i) => (
          <div key={i}>
            <b>{layer.kind}</b> ({items.length}){layer.height ? ` · height: ${layer.height}` : ''}
            {legend?.kind === 'numeric' && (
              <span>
                {' '}· {layer.color}: {legend.min.toFixed(1)}
                <span className="ramp" style={{ background: `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map((t) => ramp(layer.colorScheme ?? 'viridis', t)).join(',')})` }} />
                {legend.max.toFixed(1)}
              </span>
            )}
            {legend?.kind === 'cat' && (
              <span>
                {' '}· {layer.color}:{' '}
                {legend.cats.map((c, j) => (
                  <span key={c} className="cat-chip"><i style={{ background: CATEGORY[j % CATEGORY.length] }} />{c}</span>
                ))}
              </span>
            )}
          </div>
        ))}
        <div className="muted">drag to rotate/tilt · scroll to zoom</div>
      </div>
    </div>
  );
}
