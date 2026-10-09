// The playground: two character symbols on an SVG stage. Dragging a symbol is [human generate] / [human modify] on motion.
import { useRef } from 'react';
import { CharId, CHAR_IDS, Point, Portrait, Setting, Track } from '../../shared/types.ts';

const W = 800;
const H = 500;
const R = 34;

interface Props {
  setting: Setting;
  portraits: Portrait[];
  positions: Record<CharId, Point>;
  trails?: Partial<Record<CharId, Track>>;
  caption?: string;
  badge?: string;
  interactive: boolean;
  onDragStart: (c: CharId, pointerId: number, p: Point) => void;
  onDragMove: (pointerId: number, p: Point) => void;
  onDragEnd: (pointerId: number) => void;
}

export function Stage(props: Props) {
  const svgRef = useRef<SVGSVGElement>(null);

  const toNorm = (e: React.PointerEvent): Point => {
    const svg = svgRef.current!;
    const rect = svg.getBoundingClientRect();
    return {
      x: Math.min(0.97, Math.max(0.03, (e.clientX - rect.left) / rect.width)),
      y: Math.min(0.96, Math.max(0.04, (e.clientY - rect.top) / rect.height)),
    };
  };

  const path = (t: Track) => t.map((p, i) => `${i ? 'L' : 'M'}${(p.x * W).toFixed(1)},${(p.y * H).toFixed(1)}`).join(' ');

  return (
    <div className="stage-wrap">
      <svg
        ref={svgRef}
        className={`stage ${props.interactive ? 'interactive' : ''}`}
        viewBox={`0 0 ${W} ${H}`}
        onPointerMove={(e) => props.onDragMove(e.pointerId, toNorm(e))}
        onPointerUp={(e) => props.onDragEnd(e.pointerId)}
        onPointerCancel={(e) => props.onDragEnd(e.pointerId)}
      >
        <defs>
          <clipPath id="tokenClip">
            <circle cx={0} cy={0} r={R - 3} />
          </clipPath>
          <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#e7e2d6" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width={W} height={H} fill="#faf7ef" />
        <rect width={W} height={H} fill="url(#grid)" />
        <text x={16} y={28} className="stage-title">{props.setting.title || 'Untitled story'}</text>
        {props.badge && (
          <text x={W - 16} y={28} textAnchor="end" className="stage-badge">{props.badge}</text>
        )}

        {CHAR_IDS.map((c) => {
          const t = props.trails?.[c];
          return t && t.length > 1 ? (
            <path key={`trail-${c}`} d={path(t)} fill="none" stroke={props.setting.characters[c].color} strokeOpacity={0.45} strokeWidth={3} strokeDasharray="6 5" />
          ) : null;
        })}

        {CHAR_IDS.map((c) => {
          const ch = props.setting.characters[c];
          const p = props.positions[c];
          const portrait = props.portraits.find((q) => q.character === c);
          return (
            <g
              key={c}
              transform={`translate(${p.x * W},${p.y * H})`}
              className="token"
              onPointerDown={(e) => {
                if (!props.interactive) return;
                (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId);
                props.onDragStart(c, e.pointerId, toNorm(e));
              }}
            >
              <circle r={R} fill={ch.color} />
              {portrait ? (
                <image href={portrait.dataUrl} x={-(R - 3)} y={-(R - 3)} width={(R - 3) * 2} height={(R - 3) * 2} clipPath="url(#tokenClip)" preserveAspectRatio="xMidYMid slice" />
              ) : (
                <text textAnchor="middle" dy="0.35em" className="token-initial">{(ch.name || c).slice(0, 1).toUpperCase()}</text>
              )}
              <text y={R + 16} textAnchor="middle" className="token-name">{ch.name || c}</text>
            </g>
          );
        })}
      </svg>
      {props.caption !== undefined && <div className="caption">{props.caption || ' '}</div>}
    </div>
  );
}
