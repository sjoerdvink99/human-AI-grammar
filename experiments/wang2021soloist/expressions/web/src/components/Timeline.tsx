import { useRef, useState } from 'react';
import type { Note, Region, Stage } from '../types';
import { STAGE_COLOR } from '../pipeline/stages';

interface Props {
  duration: number;
  regions: Region[];
  notes: Note[];
  stages: Record<string, Stage>;
  selectedId: string | null;
  highlight?: Record<string, number>; // regionId → similarity
  queryId?: string | null;
  playhead: number;
  editable: boolean;
  width: number;
  onSelect: (id: string) => void;
  onSeek: (t: number) => void;
  onChange: (regions: Region[]) => void;
}

const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

/**
 * Whole-song timeline: regions (selection spatial) as blocks over a reference-note strip.
 * Selecting a block is the human select of P3/P4; dragging edges in edit mode is the P2 human modify.
 */
export function Timeline({ duration, regions, notes, stages, selectedId, highlight, queryId, playhead, editable, width, onSelect, onSeek, onChange }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ id: string; edge: 'start' | 'end'; t: number } | null>(null);
  const H = 120;
  const x = (t: number) => (t / Math.max(duration, 0.01)) * width;
  const tAt = (clientX: number) => {
    const r = svgRef.current!.getBoundingClientRect();
    return Math.max(0, Math.min(duration, ((clientX - r.left) / r.width) * duration));
  };
  const midis = notes.map((n) => n.midi);
  const lo = midis.length ? Math.min(...midis) : 50;
  const hi = midis.length ? Math.max(...midis) : 70;
  const ny = (m: number) => 62 + (1 - (m - lo) / Math.max(1, hi - lo)) * 50;

  const shown = regions.map((r) => (drag && drag.id === r.id ? { ...r, [drag.edge]: drag.t } : r));
  const ticks: number[] = [];
  const step = duration > 300 ? 60 : duration > 90 ? 15 : 5;
  for (let t = 0; t <= duration; t += step) ticks.push(t);

  return (
    <svg
      ref={svgRef}
      width={width}
      height={H}
      className="timeline"
      onMouseMove={(e) => drag && setDrag({ ...drag, t: tAt(e.clientX) })}
      onMouseUp={() => {
        if (!drag) return;
        const next = regions.map((r) => {
          if (r.id !== drag.id) return r;
          const u = { ...r, [drag.edge]: drag.t };
          if (u.end - u.start < 0.3) return r;
          return u;
        });
        setDrag(null);
        onChange(next);
      }}
      onMouseLeave={() => setDrag(null)}
    >
      <rect x={0} y={0} width={width} height={H} fill="#fff" onClick={(e) => onSeek(tAt(e.clientX))} />
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={0} y2={H} stroke="#eef0f2" />
          <text x={x(t) + 2} y={H - 3} fontSize={9} fill="#99a">{fmt(t)}</text>
        </g>
      ))}
      {shown.map((r) => {
        const sel = r.id === selectedId;
        const sim = highlight?.[r.id];
        const isQuery = r.id === queryId;
        return (
          <g key={r.id}>
            <rect
              x={x(r.start)}
              y={6}
              width={Math.max(2, x(r.end) - x(r.start))}
              height={46}
              rx={3}
              fill={STAGE_COLOR[stages[r.id] ?? 'new']}
              opacity={sel ? 0.95 : 0.55}
              stroke={isQuery ? '#222' : sim !== undefined ? '#6a3df0' : sel ? '#111' : 'none'}
              strokeWidth={isQuery || sim !== undefined ? 3 : sel ? 2 : 0}
              style={{ cursor: 'pointer' }}
              onClick={() => onSelect(r.id)}
            >
              <title>{`${r.name} (${r.start.toFixed(1)}–${r.end.toFixed(1)} s) · ${stages[r.id] ?? 'new'}${sim !== undefined ? ` · similarity ${(sim * 100).toFixed(0)}%` : ''}`}</title>
            </rect>
            {x(r.end) - x(r.start) > 30 && (
              <text x={x(r.start) + 3} y={20} fontSize={10} fill="#fff" pointerEvents="none">{r.name.replace('Phrase ', 'P')}</text>
            )}
            {editable && sel && (['start', 'end'] as const).map((edge) => (
              <rect
                key={edge}
                x={x(r[edge]) - 4}
                y={2}
                width={8}
                height={54}
                fill="#111"
                opacity={0.7}
                rx={2}
                style={{ cursor: 'ew-resize' }}
                onMouseDown={(e) => { e.stopPropagation(); setDrag({ id: r.id, edge, t: r[edge] }); }}
              />
            ))}
          </g>
        );
      })}
      {notes.map((n, i) => (
        <rect key={i} x={x(n.start)} y={ny(n.midi)} width={Math.max(1, x(n.end) - x(n.start))} height={2.5} fill="#5b6b7f" pointerEvents="none" />
      ))}
      <line x1={x(playhead)} x2={x(playhead)} y1={0} y2={H} stroke="#d0342c" strokeWidth={1.5} pointerEvents="none" />
    </svg>
  );
}
