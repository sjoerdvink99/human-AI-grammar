// Slide viewport. Renders scan_1 and, depending on the level, local_view_1 / hpf_view_1 / cell_view_1.
// Overlays (local, hpf and cell recommendations) are drawn in scan coordinates and are the
// affordances for the [human select] steps of processes 2, 3 and 6.
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type WheelEvent as RWheelEvent } from 'react';
import type { MitosisDetection, MitosisJudgment, Region, Scan, Tile } from '../../shared/types';

export interface ViewState {
  cx: number;
  cy: number;
  scale: number; // screen px per scan px
  animate: boolean;
}

export type Level = 'overview' | 'local' | 'hpf' | 'cell';

interface Props {
  scan: Scan;
  view: ViewState;
  onView: (v: ViewState) => void;
  onSize: (w: number, h: number) => void;
  level: Level;
  aiEnabled: boolean;
  local: Region[];
  hpf: Region[];
  cells: MitosisDetection[];
  judgments: Record<string, MitosisJudgment>;
  selectedLocalId?: string;
  currentHpfTile?: Tile;
  selectedCellId?: string;
  onSelectLocal: (r: Region) => void;
  onSelectHpf: (r: Region) => void;
  onSelectCell: (c: MitosisDetection) => void;
  onEdge: (dc: number, dr: number) => void;
  edgeAvailable: (dc: number, dr: number) => boolean;
}

export function Viewer(p: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);

  useEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => {
      setSize({ w: el.clientWidth, h: el.clientHeight });
      p.onSize(el.clientWidth, el.clientHeight);
    });
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { cx, cy, scale } = p.view;
  const tx = size.w / 2 - cx * scale;
  const ty = size.h / 2 - cy * scale;
  const px = (n: number) => n / scale; // screen px -> scan px

  const onPointerDown = (e: RPointerEvent) => {
    if ((e.target as Element).closest('[data-hit]')) return;
    drag.current = { x: e.clientX, y: e.clientY, cx, cy, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    p.onView({ cx: d.cx - dx / scale, cy: d.cy - dy / scale, scale, animate: false });
  };
  const onPointerUp = () => (drag.current = null);
  const onWheel = (e: RWheelEvent) => {
    const rect = ref.current!.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const ix = (mx - tx) / scale;
    const iy = (my - ty) / scale;
    const ns = Math.max(0.05, Math.min(16, scale * Math.exp(-e.deltaY * 0.0015)));
    p.onView({ cx: ix - (mx - size.w / 2) / ns, cy: iy - (my - size.h / 2) / ns, scale: ns, animate: false });
  };

  const showLocal = p.aiEnabled && p.level === 'overview';
  const showHpf = p.aiEnabled && p.level === 'local';
  const showCells = p.aiEnabled && (p.level === 'hpf' || p.level === 'cell');
  const hpfInLocal = p.hpf.filter((h) => !p.selectedLocalId || h.localId === p.selectedLocalId);
  const hpfOutside = p.hpf.filter((h) => p.selectedLocalId && h.localId !== p.selectedLocalId);

  return (
    <div
      ref={ref}
      className="viewer"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onWheel={onWheel}
    >
      <div
        className="viewer-world"
        style={{
          width: p.scan.width,
          height: p.scan.height,
          transform: `translate(${tx}px, ${ty}px) scale(${scale})`,
          transition: p.view.animate ? 'transform 650ms cubic-bezier(.2,.7,.2,1)' : 'none',
        }}
      >
        <img src={p.scan.url} width={p.scan.width} height={p.scan.height} draggable={false} alt="scan" />
        <svg width={p.scan.width} height={p.scan.height} className="overlay">
          {showLocal &&
            p.local.map((r) => (
              <g key={r.id} data-hit className="rec local" onClick={() => p.onSelectLocal(r)}>
                <rect x={r.x} y={r.y} width={r.w} height={r.h} />
                <RankBadge x={r.x} y={r.y} rank={r.rank} k={px(1)} />
              </g>
            ))}
          {showHpf && (
            <>
              {hpfOutside.map((r) => (
                <g key={r.id} data-hit className="rec hpf faint" onClick={() => p.onSelectHpf(r)}>
                  <rect x={r.x} y={r.y} width={r.w} height={r.h} />
                  <RankBadge x={r.x} y={r.y} rank={r.rank} k={px(1)} />
                </g>
              ))}
              {hpfInLocal.map((r) => (
                <g key={r.id} data-hit className="rec hpf" onClick={() => p.onSelectHpf(r)}>
                  <rect x={r.x} y={r.y} width={r.w} height={r.h} />
                  <RankBadge x={r.x} y={r.y} rank={r.rank} k={px(1)} />
                </g>
              ))}
            </>
          )}
          {(p.level === 'hpf' || p.level === 'cell') && p.currentHpfTile && (
            <rect className="hpf-frame" x={p.currentHpfTile.x} y={p.currentHpfTile.y} width={p.currentHpfTile.w} height={p.currentHpfTile.h} />
          )}
          {showCells &&
            p.cells.map((c) => {
              const j = p.judgments[c.id];
              return (
                <g
                  key={c.id}
                  data-hit
                  className={`cell ${j ?? 'unjudged'} ${c.id === p.selectedCellId ? 'selected' : ''}`}
                  onClick={() => p.onSelectCell(c)}
                >
                  <circle cx={c.x} cy={c.y} r={Math.max(16, px(14))} />
                  {p.level === 'hpf' && (
                    <text x={c.x + Math.max(16, px(14)) + px(3)} y={c.y - px(4)} style={{ fontSize: px(11) }}>
                      {Math.round(c.probability * 100)}%
                    </text>
                  )}
                </g>
              );
            })}
        </svg>
      </div>

      {/* Process 6: click the viewport edge to move to the adjacent High-Power Field. */}
      {p.level === 'hpf' &&
        ([
          ['up', 0, -1],
          ['down', 0, 1],
          ['left', -1, 0],
          ['right', 1, 0],
        ] as const).map(([name, dc, dr]) =>
          p.edgeAvailable(dc, dr) ? (
            <button key={name} className={`edge edge-${name}`} onClick={() => p.onEdge(dc, dr)} title={`Adjacent field ${name}`}>
              {{ up: '▲', down: '▼', left: '◀', right: '▶' }[name]}
            </button>
          ) : null,
        )}
    </div>
  );
}

function RankBadge({ x, y, rank, k }: { x: number; y: number; rank: number; k: number }) {
  const r = 13 * k;
  return (
    <g className="badge">
      <circle cx={x + r + 4 * k} cy={y + r + 4 * k} r={r} />
      <text x={x + r + 4 * k} y={y + r + 4 * k} dy={5 * k} style={{ fontSize: 14 * k }} textAnchor="middle">
        {rank}
      </text>
    </g>
  );
}
