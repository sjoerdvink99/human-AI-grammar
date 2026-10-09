// Process 11: [tool extract] r13 → r43 palette; [tool translate] → r44 swatch chart; [human select] r45 kept colours;
// [tool compose] → r46 recoloured board.
import { useMemo, useState } from 'react';
import type { Board } from '../types.ts';
import { extractPalette, recolorBoard } from '../tools.ts';

export function PalettePanel({ board, onApply }: { board: Board; onApply: (b: Board) => void }) {
  const palette = useMemo(() => extractPalette(board), [board]); // r43
  const [keep, setKeep] = useState<Set<string>>(new Set()); // r45
  const max = Math.max(1, ...palette.map((p) => p.count));
  const toggle = (c: string) => setKeep((s) => { const n = new Set(s); n.has(c) ? n.delete(c) : n.add(c); return n; });
  const kept = palette.filter((p) => keep.has(p.color)).map((p) => p.color);
  return (
    <section className="panel">
      <h3>Palette <span className="muted">(r43 → r44)</span></h3>
      <p className="muted">Click the colours to keep. Applying maps every other colour on the board to its nearest kept colour.</p>
      <svg className="palette-chart" viewBox={`0 0 ${palette.length * 26 + 4} 130`} role="img" aria-label="Colour usage on the board">
        {palette.map((p, i) => {
          const h = 8 + (p.count / max) * 92;
          const on = keep.has(p.color);
          return (
            <g key={p.color} transform={`translate(${i * 26 + 2},0)`} onClick={() => toggle(p.color)} style={{ cursor: 'pointer' }}>
              <title>{`${p.color} — used ${p.count}×`}</title>
              <rect y={104 - h} width={22} height={h} rx={3} fill={p.color} stroke={on ? '#111827' : '#d1d5db'} strokeWidth={on ? 2.5 : 1} />
              {on && <text x={11} y={120} textAnchor="middle" fontSize={12} fill="#111827">✓</text>}
            </g>
          );
        })}
      </svg>
      <div className="row">
        <span className="muted">{kept.length} of {palette.length} kept</span>
        <button className="primary" disabled={kept.length === 0} onClick={() => { onApply(recolorBoard(board, kept)); setKeep(new Set()); }}>Apply palette</button>
      </div>
    </section>
  );
}
