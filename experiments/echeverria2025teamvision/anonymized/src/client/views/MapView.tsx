// r10 — composed view: floor plan (r9) + position trails (r6) + where people spoke (r5).
import type { FloorPlan } from '../../shared/types.ts';
import { useWidth } from '../util.ts';
import { Legend, type ViewProps } from './ViewsGrid.tsx';

export function FloorPlanSvg({ floorPlan, width, children }: { floorPlan: FloorPlan | null; width: number; children: (sx: (x: number) => number, sy: (y: number) => number) => React.ReactNode }) {
  const wm = floorPlan?.widthM ?? 12;
  const hm = floorPlan?.heightM ?? 8;
  const h = (width * hm) / wm;
  const sx = (x: number) => (x / wm) * width;
  const sy = (y: number) => (y / hm) * h;
  return (
    <svg width={width} height={h} className="floor">
      {floorPlan ? <image href={`/files/${floorPlan.file}`} x={0} y={0} width={width} height={h} preserveAspectRatio="none" opacity={0.85} /> : <rect width={width} height={h} fill="#f8fafc" stroke="#cbd5e1" />}
      {children(sx, sy)}
    </svg>
  );
}

export function MapView({ d, participants, color, picked, onPick, floorPlan }: ViewProps & { floorPlan: FloorPlan | null }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const dim = picked.length > 0;
  const hasData = Object.values(d.map.trails).some((t) => t.length);
  return (
    <div className="card" ref={ref}>
      <div className="card-title">Floor plan (r10) <span className="hint">trails · ● = speaking {floorPlan ? '' : '· no floor plan uploaded'}</span></div>
      {!hasData ? (
        <div className="placeholder">No position data in scope.</div>
      ) : (
        <FloorPlanSvg floorPlan={floorPlan} width={Math.min(w, 560)}>
          {(sx, sy) => (
            <>
              {participants.map((p) => {
                const tr = d.map.trails[p] ?? [];
                const on = picked.includes(p);
                return (
                  <polyline key={p} className="pickable" points={tr.map((q) => `${sx(q.x)},${sy(q.y)}`).join(' ')} fill="none" stroke={color(p)} strokeWidth={on ? 3 : 1.5} opacity={dim && !on ? 0.25 : 0.8} onClick={() => onPick(p)}>
                    <title>{p}</title>
                  </polyline>
                );
              })}
              {d.map.speech.map((q, i) => (
                <circle key={i} cx={sx(q.x)} cy={sy(q.y)} r={3} fill={color(q.participant)} opacity={dim && !picked.includes(q.participant) ? 0.1 : 0.45} pointerEvents="none" />
              ))}
            </>
          )}
        </FloorPlanSvg>
      )}
      <Legend participants={participants} color={color} picked={picked} onPick={onPick} />
    </div>
  );
}
