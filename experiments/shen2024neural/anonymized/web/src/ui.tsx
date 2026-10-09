// Shared UI pieces: async job state for generative (~) steps, image view with region selection.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Rect } from '../../shared/types';
import { normRect, toDataUrl } from '../../shared/svg';
import { viewBoxRect } from './svgdom';

/** Loading / error / elapsed-time state for one model operation. */
export function useJob() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(0);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);
  async function run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(label);
    setError(null);
    setStarted(Date.now());
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
      return undefined;
    } finally {
      setBusy(null);
    }
  }
  const status = (
    <>
      {busy && (
        <div className="status busy">
          <span className="spinner" /> {busy} · {Math.round((Date.now() - started) / 1000)}s
        </div>
      )}
      {error && (
        <div className="status error" onClick={() => setError(null)} title="dismiss">
          {error}
        </div>
      )}
    </>
  );
  return { busy, error, run, status };
}

export interface Overlay {
  rect: Rect;
  color: string;
  label?: string;
  dashed?: boolean;
}

/** An SVG image shown as <img> (isolated ids/styles) with an optional drag-to-select region. */
export function ImageView({
  svg,
  region,
  onRegion,
  overlays = [],
  className,
  checker,
}: {
  svg: string;
  region?: Rect | null;
  onRegion?: (r: Rect | null) => void;
  overlays?: Overlay[];
  className?: string;
  checker?: boolean;
}) {
  const vb = safeViewBox(svg);
  const ref = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ a: { x: number; y: number }; b: { x: number; y: number } } | null>(null);
  const toLocal = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: vb.x + ((e.clientX - r.left) / r.width) * vb.w, y: vb.y + ((e.clientY - r.top) / r.height) * vb.h };
  };
  const shown = drag ? normRect(drag.a, drag.b) : region;
  return (
    <div className={`imageview ${checker ? 'checker' : ''} ${className ?? ''}`} style={{ aspectRatio: `${vb.w} / ${vb.h}` }}>
      <img src={toDataUrl(svg)} alt="" draggable={false} />
      <svg
        ref={ref}
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        preserveAspectRatio="none"
        className={onRegion ? 'overlay selectable' : 'overlay'}
        onPointerDown={(e) => {
          if (!onRegion) return;
          (e.target as Element).setPointerCapture?.(e.pointerId);
          const p = toLocal(e);
          setDrag({ a: p, b: p });
        }}
        onPointerMove={(e) => drag && setDrag({ ...drag, b: toLocal(e) })}
        onPointerUp={() => {
          if (!drag || !onRegion) return;
          const r = normRect(drag.a, drag.b);
          setDrag(null);
          onRegion(r.w > vb.w / 100 && r.h > vb.h / 100 ? r : null);
        }}
      >
        {overlays.map((o, i) => (
          <g key={i}>
            <rect x={o.rect.x} y={o.rect.y} width={o.rect.w} height={o.rect.h} fill="none" stroke={o.color} strokeWidth={vb.w / 200} strokeDasharray={o.dashed ? `${vb.w / 60} ${vb.w / 120}` : undefined} />
            {o.label && (
              <text x={o.rect.x + 3} y={o.rect.y + vb.w / 30} fontSize={vb.w / 34} fill={o.color} stroke="#fff" strokeWidth={vb.w / 400} paintOrder="stroke">
                {o.label}
              </text>
            )}
          </g>
        ))}
        {shown && <rect x={shown.x} y={shown.y} width={shown.w} height={shown.h} fill="rgba(255,122,0,0.15)" stroke="#ff7a00" strokeWidth={vb.w / 170} strokeDasharray={`${vb.w / 50} ${vb.w / 100}`} />}
      </svg>
    </div>
  );
}

function safeViewBox(svg: string): Rect {
  try {
    return viewBoxRect(svg);
  } catch {
    return { x: 0, y: 0, w: 512, h: 512 };
  }
}

export function download(svg: string, name: string) {
  const a = document.createElement('a');
  a.href = toDataUrl(svg);
  a.download = `${name}.svg`;
  a.click();
}

export function Section({ title, rep, children, aside }: { title: string; rep?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="section">
      <header>
        <h3>
          {title} {rep && <code className="rep">{rep}</code>}
        </h3>
        {aside}
      </header>
      {children}
    </section>
  );
}
