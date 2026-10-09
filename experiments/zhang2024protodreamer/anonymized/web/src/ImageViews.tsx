import { useRef, useState } from 'react';
import type { Point, RectSelection, SvgImage } from '../../shared/types.ts';

export const svgUrl = (svg: string) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);

export function viewBoxOf(svg: string): { width: number; height: number } {
  const vb = svg.match(/viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  return vb ? { width: Number(vb[1]), height: Number(vb[2]) } : { width: 640, height: 480 };
}

/** Renders an SVG artifact as an <img> (scripts never run in this context). */
export function SvgView({ image, className, onClick, selected }: { image: SvgImage | string; className?: string; onClick?: () => void; selected?: boolean }) {
  const svg = typeof image === 'string' ? image : image.svg;
  return (
    <img
      className={`svg-view ${className ?? ''} ${selected ? 'selected' : ''} ${onClick ? 'clickable' : ''}`}
      src={svgUrl(svg)}
      onClick={onClick}
      alt={typeof image === 'string' ? 'image' : (image.note ?? 'image')}
      draggable={false}
    />
  );
}

function useToViewBox(svg: string) {
  const ref = useRef<SVGSVGElement>(null);
  const vb = viewBoxOf(svg);
  const to = (e: React.PointerEvent): Point => {
    const r = ref.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(vb.width, ((e.clientX - r.left) / r.width) * vb.width)),
      y: Math.max(0, Math.min(vb.height, ((e.clientY - r.top) / r.height) * vb.height)),
    };
  };
  return { ref, vb, to };
}

/** human select -> r15: drag a rectangle on the chosen image r14 */
export function RegionSelector({ image, region, onRegion }: { image: SvgImage; region: RectSelection | null; onRegion: (r: RectSelection | null) => void }) {
  const { ref, vb, to } = useToViewBox(image.svg);
  const [start, setStart] = useState<Point | null>(null);
  return (
    <svg
      ref={ref}
      className="overlay-canvas crosshair"
      viewBox={`0 0 ${vb.width} ${vb.height}`}
      onPointerDown={(e) => {
        const p = to(e);
        setStart(p);
        onRegion({ x: p.x, y: p.y, w: 0, h: 0 });
      }}
      onPointerMove={(e) => {
        if (!start) return;
        const p = to(e);
        onRegion({ x: Math.min(p.x, start.x), y: Math.min(p.y, start.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) });
      }}
      onPointerUp={() => setStart(null)}
      onPointerLeave={() => setStart(null)}
    >
      <image href={svgUrl(image.svg)} width={vb.width} height={vb.height} />
      {region && region.w > 0 && (
        <>
          <path
            d={`M0 0H${vb.width}V${vb.height}H0Z M${region.x} ${region.y}v${region.h}h${region.w}v${-region.h}Z`}
            fill="rgba(0,0,0,0.35)"
            fillRule="evenodd"
            pointerEvents="none"
          />
          <rect x={region.x} y={region.y} width={region.w} height={region.h} fill="none" stroke="#ffd400" strokeWidth={2} strokeDasharray="6 4" pointerEvents="none" />
        </>
      )}
    </svg>
  );
}

/**
 * human select -> r18* (handle points, "handles" step)
 * human specify -> r19* (target points, "targets" step: drag each target marker)
 */
export function DragPointEditor({
  image,
  step,
  handles,
  targets,
  onHandles,
  onTargets,
}: {
  image: SvgImage;
  step: 'handles' | 'targets';
  handles: Point[];
  targets: Point[];
  onHandles: (h: Point[]) => void;
  onTargets: (t: Point[]) => void;
}) {
  const { ref, vb, to } = useToViewBox(image.svg);
  const [dragging, setDragging] = useState<number | null>(null);
  const r = Math.max(5, vb.width / 90);
  return (
    <svg
      ref={ref}
      className={`overlay-canvas ${step === 'handles' ? 'crosshair' : ''}`}
      viewBox={`0 0 ${vb.width} ${vb.height}`}
      onPointerDown={(e) => {
        if (step === 'handles') onHandles([...handles, to(e)]);
      }}
      onPointerMove={(e) => {
        if (dragging === null) return;
        const next = [...targets];
        next[dragging] = to(e);
        onTargets(next);
      }}
      onPointerUp={() => setDragging(null)}
      onPointerLeave={() => setDragging(null)}
    >
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M0 0L10 5L0 10z" fill="#1e6fff" />
        </marker>
      </defs>
      <image href={svgUrl(image.svg)} width={vb.width} height={vb.height} />
      {handles.map((h, i) => {
        const t = targets[i];
        return (
          <g key={i}>
            {step === 'targets' && t && (
              <line x1={h.x} y1={h.y} x2={t.x} y2={t.y} stroke="#1e6fff" strokeWidth={3} markerEnd="url(#arrow)" pointerEvents="none" />
            )}
            <circle cx={h.x} cy={h.y} r={r} fill="#e5383b" stroke="#fff" strokeWidth={2} pointerEvents="none" />
            <text x={h.x + r + 2} y={h.y - r} fontSize={r * 2.2} fill="#fff" stroke="#000" strokeWidth={0.6} pointerEvents="none">
              {i + 1}
            </text>
            {step === 'targets' && t && (
              <circle
                cx={t.x}
                cy={t.y}
                r={r}
                fill="#1e6fff"
                stroke="#fff"
                strokeWidth={2}
                style={{ cursor: 'grab' }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDragging(i);
                }}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
