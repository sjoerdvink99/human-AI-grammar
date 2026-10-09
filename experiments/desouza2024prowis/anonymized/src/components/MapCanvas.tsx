// r1 terrain image with water overlay; supports drawing rectangles (r3 regions, r14 probe).
import { useEffect, useRef, useState } from 'react';
import type { Region, RegionKind } from '../../shared/types.ts';

export type DrawMode = 'none' | RegionKind | 'erase' | 'probe';

interface Props {
  N: number;
  heights: number[];
  depth?: Float32Array | null;
  depthMax?: number;
  regions?: Region[];
  probe?: Region | null;
  mode?: DrawMode;
  size?: number;
  onRegion?: (r: Region) => void;
  onErase?: (id: string) => void;
  onProbe?: (r: Region | null) => void;
}

const REGION_COLOR: Record<RegionKind, string> = { source: '#0b84d8', barrier: '#c0392b' };

export function MapCanvas({ N, heights, depth, depthMax = 1, regions = [], probe, mode = 'none', size = 384, onRegion, onErase, onProbe }: Props) {
  const base = useRef<HTMLCanvasElement>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const cell = size / N;

  useEffect(() => {
    const c = base.current!;
    const small = document.createElement('canvas');
    small.width = N;
    small.height = N;
    const sctx = small.getContext('2d')!;
    const img = sctx.createImageData(N, N);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        const h = heights[i];
        // simple hill shading from the north-west
        const dx = heights[y * N + Math.min(N - 1, x + 1)] - heights[y * N + Math.max(0, x - 1)];
        const dy = heights[Math.min(N - 1, y + 1) * N + x] - heights[Math.max(0, y - 1) * N + x];
        const shade = Math.max(0.55, Math.min(1.2, 0.9 - (dx + dy) * 4));
        let r = (110 + 120 * h) * shade;
        let g = (140 + 80 * h) * shade;
        let b = (90 + 90 * h) * shade;
        const w = depth ? depth[i] : 0;
        if (w > 0.005) {
          const a = Math.min(0.92, 0.35 + 0.6 * Math.min(1, w / depthMax));
          const t = Math.min(1, w / depthMax);
          r = r * (1 - a) + (90 - 70 * t) * a;
          g = g * (1 - a) + (170 - 100 * t) * a;
          b = b * (1 - a) + (235 - 60 * t) * a;
        }
        img.data.set([r, g, b, 255], i * 4);
      }
    sctx.putImageData(img, 0, 0);
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(small, 0, 0, size, size);
  }, [N, heights, depth, depthMax, size]);

  const toCell = (e: React.PointerEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(N - 1, Math.floor(((e.clientX - rect.left) / rect.width) * N))),
      y: Math.max(0, Math.min(N - 1, Math.floor(((e.clientY - rect.top) / rect.height) * N))),
    };
  };
  const interactive = mode !== 'none';

  const onDown = (e: React.PointerEvent) => {
    if (!interactive) return;
    const p = toCell(e);
    if (mode === 'erase') {
      const hit = [...regions].reverse().find((r) => p.x >= r.x0 && p.x < r.x1 && p.y >= r.y0 && p.y < r.y1);
      if (hit) onErase?.(hit.id);
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const p = toCell(e);
    setDrag({ ...drag, x1: p.x, y1: p.y });
  };
  const onUp = () => {
    if (!drag) return;
    const r: Region = {
      id: `r${Date.now().toString(36)}`,
      kind: mode === 'barrier' ? 'barrier' : 'source',
      x0: Math.min(drag.x0, drag.x1),
      y0: Math.min(drag.y0, drag.y1),
      x1: Math.max(drag.x0, drag.x1) + 1,
      y1: Math.max(drag.y0, drag.y1) + 1,
    };
    setDrag(null);
    if (mode === 'probe') onProbe?.(r);
    else onRegion?.(r);
  };

  const rect = (r: { x0: number; y0: number; x1: number; y1: number }) => ({
    x: r.x0 * cell,
    y: r.y0 * cell,
    width: (r.x1 - r.x0) * cell,
    height: (r.y1 - r.y0) * cell,
  });

  return (
    <div className="map" style={{ width: size, height: size, cursor: interactive ? 'crosshair' : 'default' }}>
      <canvas ref={base} width={size} height={size} />
      <svg width={size} height={size} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
        {regions.map((r) => (
          <rect key={r.id} {...rect(r)} fill={REGION_COLOR[r.kind]} fillOpacity={0.35} stroke={REGION_COLOR[r.kind]} strokeWidth={2}>
            <title>{r.kind}</title>
          </rect>
        ))}
        {probe && <rect {...rect(probe)} fill="none" stroke="#ffd400" strokeWidth={2.5} strokeDasharray="5 3" />}
        {drag && (
          <rect
            {...rect({ x0: Math.min(drag.x0, drag.x1), y0: Math.min(drag.y0, drag.y1), x1: Math.max(drag.x0, drag.x1) + 1, y1: Math.max(drag.y0, drag.y1) + 1 })}
            fill="none"
            stroke={mode === 'probe' ? '#ffd400' : mode === 'barrier' ? REGION_COLOR.barrier : REGION_COLOR.source}
            strokeWidth={2}
          />
        )}
      </svg>
    </div>
  );
}
