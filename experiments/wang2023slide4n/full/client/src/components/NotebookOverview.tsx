import { useMemo, useState } from 'react';
import type { CellFeatures, CellRelevance, Notebook } from '../../../shared/types';
import { relevanceTo } from '../../../shared/relevance';

// notebook_overview_1 (artifact visual) — [tool translate] from cell_relevance_1, and the surface for [human select].
interface Props {
  notebook: Notebook;
  relevance: CellRelevance;
  features: CellFeatures[];
  selected: string[];
  onToggle: (cellId: string) => void;
  onFocusCell: (cellId: string) => void;
}

const ROW = 22;
const ARC_X = 70;
const BAR_X = 78;
const BAR_W = 120;

export default function NotebookOverview({ notebook, relevance, features, selected, onToggle, onFocusCell }: Props) {
  const [hover, setHover] = useState<string | null>(null);
  const focus = hover ? [hover] : selected;
  const scores = useMemo(() => relevanceTo(relevance, focus), [relevance, focus]);
  const y = (i: number) => 10 + i * ROW + ROW / 2;
  const index = new Map(notebook.cells.map((c, i) => [c.id, i]));
  const height = 20 + notebook.cells.length * ROW;
  const maxW = Math.max(1, ...relevance.edges.map((e) => e.weight));

  return (
    <div className="overview">
      <div className="panel-title">Notebook overview</div>
      <div className="overview-legend">
        <span><i className="sw code" /> code</span>
        <span><i className="sw md" /> markdown</span>
        <span><i className="sw heat" /> related to {hover ? 'hovered' : 'selected'}</span>
      </div>
      <svg width={BAR_X + BAR_W + 8} height={height} role="list" aria-label="Notebook cells and their relationships">
        {relevance.edges.map((e) => {
          const a = index.get(e.source);
          const b = index.get(e.target);
          if (a === undefined || b === undefined) return null;
          const y1 = y(a);
          const y2 = y(b);
          const bulge = Math.min(ARC_X - 4, 8 + Math.abs(b - a) * 7);
          const active = focus.includes(e.source) || focus.includes(e.target);
          return (
            <path
              key={`${e.source}-${e.target}`}
              d={`M ${ARC_X} ${y1} C ${ARC_X - bulge} ${y1}, ${ARC_X - bulge} ${y2}, ${ARC_X} ${y2}`}
              fill="none"
              stroke={e.kind === 'describes' ? '#9aa4b2' : active ? '#d9480f' : '#c3cad5'}
              strokeDasharray={e.kind === 'describes' ? '2 2' : undefined}
              strokeWidth={e.kind === 'describes' ? 1 : 1 + (2.5 * e.weight) / maxW}
              opacity={focus.length && !active ? 0.35 : 0.95}
            >
              <title>{e.kind === 'describes' ? 'markdown describes the next code cell' : `shares: ${e.identifiers.join(', ')}`}</title>
            </path>
          );
        })}
        {notebook.cells.map((c, i) => {
          const lines = c.source.split('\n').length;
          const w = Math.max(14, Math.min(BAR_W, 14 + Math.log2(lines + 1) * 26));
          const isSel = selected.includes(c.id);
          const score = scores[c.id] ?? 0;
          const f = features[i];
          const label = c.type === 'markdown' ? c.source.split('\n')[0].replace(/^#+\s*/, '') : (f?.defined.slice(0, 3).join(', ') || c.source.split('\n')[0]);
          return (
            <g
              key={c.id}
              role="listitem"
              className="ov-row"
              onMouseEnter={() => setHover(c.id)}
              onMouseLeave={() => setHover(null)}
              onClick={() => {
                onToggle(c.id);
                onFocusCell(c.id);
              }}
            >
              <rect x={0} y={y(i) - ROW / 2} width={BAR_X + BAR_W + 8} height={ROW} fill={hover === c.id ? '#f1f3f5' : 'transparent'} />
              <text x={4} y={y(i) + 4} fontSize={10} fill="#6b7280">
                {i + 1}
              </text>
              {score > 0 && <rect x={BAR_X - 3} y={y(i) - 8} width={w + 6} height={16} rx={4} fill="#ff922b" opacity={0.25 + 0.6 * score} />}
              <rect
                x={BAR_X}
                y={y(i) - 6}
                width={w}
                height={12}
                rx={3}
                fill={c.type === 'code' ? '#4c6ef5' : '#adb5bd'}
                stroke={isSel ? '#111' : 'none'}
                strokeWidth={2}
              />
              <circle cx={ARC_X} cy={y(i)} r={2.5} fill="#868e96" />
              {isSel && (
                <text x={BAR_X + w + 4} y={y(i) + 4} fontSize={11} fontWeight={700}>
                  ✓
                </text>
              )}
              <title>{`Cell ${i + 1} (${c.type})\n${label}${f && c.type === 'code' ? `\ndefines: ${f.defined.join(', ') || '—'}\nuses: ${f.used.join(', ') || '—'}` : ''}\nClick to ${isSel ? 'deselect' : 'select'}`}</title>
            </g>
          );
        })}
      </svg>
      <p className="hint">Click cells to select them for a slide. Arcs connect cells that share identifiers; orange highlights cells related to the {hover ? 'hovered cell' : 'selection'}.</p>
    </div>
  );
}
