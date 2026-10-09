import { useState } from 'react';
import type { AppState } from '../../shared/types';

interface Props {
  state: AppState;
  currentEssayId: string | null;
  busy: boolean;
  onOpen: (id: string) => void;
  onClearBaseline: () => void;
}

/** process 3: [tool_1 translate] similarity_scores_1* → grading_canvas_1 */
export default function GradingCanvas({ state, currentEssayId, busy, onOpen, onClearBaseline }: Props) {
  const [sort, setSort] = useState<'similarity' | 'name'>('similarity');
  const baseline = state.essays.find((e) => e.id === state.baselineEssayId);
  const nCriteria = state.rubric?.criteria.length ?? 0;
  const total = (id: string) => Object.values(state.scores[id] ?? {}).reduce((a, b) => a + b, 0);
  const scored = (id: string) => Object.keys(state.scores[id] ?? {}).length === nCriteria && nCriteria > 0;
  const scoreOf = (id: string) => state.similarityScores.find((s) => s.essayId === id)?.score;

  const W = 280, H = 120, PAD = 16;
  const items = state.essays
    .map((e) => ({ e, s: scoreOf(e.id) }))
    .filter((x) => x.s !== undefined) as { e: AppState['essays'][number]; s: number }[];
  const minS = Math.min(0, ...items.map((i) => i.s));
  const x = (s: number) => PAD + ((s - minS) / (1 - minS || 1)) * (W - 2 * PAD);
  // stack overlapping dots
  const placed: { x: number; y: number }[] = [];
  const pos = items
    .sort((a, b) => a.s - b.s)
    .map((it) => {
      const px = x(it.s);
      let row = 0;
      while (placed.some((p) => Math.abs(p.x - px) < 16 && p.y === row)) row++;
      placed.push({ x: px, y: row });
      return { ...it, px, py: H - 34 - row * 20 };
    });

  const list = [...state.essays].sort((a, b) =>
    sort === 'name' ? a.title.localeCompare(b.title) : (scoreOf(b.id) ?? -1) - (scoreOf(a.id) ?? -1),
  );

  return (
    <div className="canvas-panel">
      <h3>
        Benchmark{' '}
        {baseline && (
          <button className="ghost small" onClick={onClearBaseline}>
            clear baseline
          </button>
        )}
      </h3>
      {!baseline ? (
        <p className="muted small">Open an essay and click “Set as baseline” to compare all essays against it.</p>
      ) : busy ? (
        <p className="spinner-text small">
          <span className="spinner" /> Embedding essays and computing similarity…
        </p>
      ) : (
        <>
          <p className="small">
            Similarity to <strong>{baseline.title}</strong> (rubric-relevant content)
          </p>
          <svg width={W} height={H} className="grading-canvas">
            <line x1={PAD} x2={W - PAD} y1={H - 20} y2={H - 20} stroke="#bbb" />
            <text x={PAD} y={H - 6} className="axis">{minS.toFixed(1)} less similar</text>
            <text x={W - PAD} y={H - 6} textAnchor="end" className="axis">more similar 1.0</text>
            {pos.map(({ e, s, px, py }) => (
              <g key={e.id} onClick={() => onOpen(e.id)} style={{ cursor: 'pointer' }}>
                <title>{`${e.title}\nsimilarity ${s.toFixed(2)}${scored(e.id) ? `\ntotal score ${total(e.id)}` : ''}`}</title>
                <circle
                  cx={px}
                  cy={py}
                  r={8}
                  fill={scored(e.id) ? '#2e9e6a' : '#fff'}
                  stroke={e.id === baseline.id ? '#d9822b' : e.id === currentEssayId ? '#2f6fdb' : '#666'}
                  strokeWidth={e.id === baseline.id || e.id === currentEssayId ? 3 : 1.5}
                />
                <text x={px} y={py + 3.5} textAnchor="middle" className="dot-label" fill={scored(e.id) ? '#fff' : '#333'}>
                  {e.title.slice(0, 1)}
                </text>
              </g>
            ))}
          </svg>
          <div className="legend small muted">
            <span><span className="ring orange" /> baseline</span> <span><span className="ring blue" /> open</span> <span><span className="dot" style={{ background: '#2e9e6a' }} /> fully scored</span>
          </div>
        </>
      )}
      <div className="sort-row small">
        Sort:{' '}
        <button className={sort === 'similarity' ? 'link active' : 'link'} onClick={() => setSort('similarity')}>similarity</button>{' '}
        <button className={sort === 'name' ? 'link active' : 'link'} onClick={() => setSort('name')}>title</button>
      </div>
      <table className="sim-table">
        <tbody>
          {list.map((e) => {
            const s = scoreOf(e.id);
            return (
              <tr key={e.id} className={e.id === currentEssayId ? 'active' : ''} onClick={() => onOpen(e.id)}>
                <td>{e.title}</td>
                <td className="bar-cell">
                  {s !== undefined && (
                    <div className="bar" style={{ width: `${Math.max(0, s) * 100}%` }} title={s.toFixed(3)} />
                  )}
                </td>
                <td className="num">{s !== undefined ? s.toFixed(2) : '–'}</td>
                <td className="num muted">{scored(e.id) ? total(e.id) : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
