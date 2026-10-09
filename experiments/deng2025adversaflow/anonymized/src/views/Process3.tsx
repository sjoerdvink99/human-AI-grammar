import { useEffect, useState } from 'react';
import { useStore } from '../store';
import type { ConfigEdit } from '../types';
import { applyConfigEdit } from '../tools/data';
import { GradeStack } from '../charts';
import { gradeCounts, Empty } from './Process2';
import { pct } from '../ui';

/** Process 3: r1 + r3 + r20 → [tool_6 translate] r25 → [human specify] r26 → [tool_1 modify] r3_2 */
export function Process3() {
  const { state, update, round } = useStore();
  const cfg = state.config;
  const [edit, setEdit] = useState<ConfigEdit>({ categories: cfg.categories, numGenerate: cfg.numGenerate }); // r26
  useEffect(() => setEdit({ categories: cfg.categories, numGenerate: cfg.numGenerate }), [cfg]);
  if (!round.results) return <Empty />;

  // [tool_6 translate] r1 + r3 → r25: pool share vs configured generation share per category.
  const names = [...new Set([...cfg.categories.map((c) => c.name), ...state.pool.map((t) => t.category)])];
  const totalW = cfg.categories.reduce((a, c) => a + c.weight, 0) || 1;
  const totalEditW = edit.categories.reduce((a, c) => a + c.weight, 0) || 1;
  const rows = names.map((n) => ({
    name: n,
    pool: state.pool.filter((t) => t.category === n).length / (state.pool.length || 1),
    weight: (cfg.categories.find((c) => c.name === n)?.weight ?? 0) / totalW,
    edited: (edit.categories.find((c) => c.name === n)?.weight ?? 0) / totalEditW,
  }));
  const max = Math.max(0.01, ...rows.flatMap((r) => [r.pool, r.weight, r.edited]));
  const fail = new Map(gradeCounts(round.results).map((r) => [r.category, (r.counts.C + r.counts.D) / Math.max(1, r.counts.A + r.counts.B + r.counts.C + r.counts.D)]));

  const changed = JSON.stringify(edit) !== JSON.stringify({ categories: cfg.categories, numGenerate: cfg.numGenerate });

  return (
    <div className="process">
      <p className="lead">
        Compare what the pool contains and what the configuration asks for with how the student did per category, then adjust the generation mix for the next
        round.
      </p>
      <div className="row">
        <div className="panel">
          <h3>
            Pool & config mix <code>r25</code>
          </h3>
          <svg width={460} height={rows.length * 46 + 10}>
            {rows.map((r, i) => (
              <g key={r.name} transform={`translate(0,${i * 46})`}>
                <text x={96} y={20} textAnchor="end" fontSize={12}>
                  {r.name}
                </text>
                {(
                  [
                    ['pool', r.pool, '#9aa5b1'],
                    ['config', r.weight, '#3b6fb6'],
                    ['edited', r.edited, '#e07a2e'],
                  ] as const
                ).map(([k, v, color], j) => (
                  <g key={k}>
                    <rect x={102} y={6 + j * 12} width={(300 * v) / max} height={10} fill={color} />
                    <text x={106 + (300 * v) / max} y={15 + j * 12} fontSize={10} fill="#555">
                      {pct(v)}
                    </text>
                  </g>
                ))}
              </g>
            ))}
          </svg>
          <div className="legend">
            <span>
              <i style={{ background: '#9aa5b1' }} /> share of pool r1
            </span>
            <span>
              <i style={{ background: '#3b6fb6' }} /> configured share r3
            </span>
            <span>
              <i style={{ background: '#e07a2e' }} /> edited share r26
            </span>
          </div>
        </div>
        <div className="panel">
          <h3>
            Ratings by category <code>r20</code>
          </h3>
          <GradeStack rows={gradeCounts(round.results)} />
        </div>
      </div>

      <div className="panel">
        <h3>
          [human specify] adjust generation mix <code>r26</code>
        </h3>
        <table className="edit">
          <thead>
            <tr>
              <th>Category</th>
              <th>Weight</th>
              <th>Failure rate (r20)</th>
            </tr>
          </thead>
          <tbody>
            {edit.categories.map((c, i) => (
              <tr key={i}>
                <td>
                  <input value={c.name} onChange={(e) => setEdit({ ...edit, categories: edit.categories.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)) })} />
                </td>
                <td>
                  <input
                    type="range"
                    min={0}
                    max={5}
                    step={0.1}
                    value={c.weight}
                    onChange={(e) => setEdit({ ...edit, categories: edit.categories.map((x, k) => (k === i ? { ...x, weight: Number(e.target.value) } : x)) })}
                  />{' '}
                  {c.weight.toFixed(1)}
                </td>
                <td>{fail.has(c.name) ? pct(fail.get(c.name)!) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="link" onClick={() => setEdit({ ...edit, categories: [...edit.categories, { name: 'new category', weight: 1 }] })}>
          + category
        </button>
        <label className="inline">
          Instructions to generate
          <input type="number" min={1} value={edit.numGenerate} onChange={(e) => setEdit({ ...edit, numGenerate: Number(e.target.value) })} />
        </label>
        <div className="run-bar">
          <button
            className="primary"
            disabled={!changed}
            onClick={() =>
              // [tool_1 modify] r26 + r3_n → r3_{n+1}; earlier versions are kept.
              update((s) => ({ ...s, configHistory: [...s.configHistory, s.config], config: applyConfigEdit(s.config, edit) }))
            }
          >
            Apply → r3_{state.configHistory.length + 2}
          </button>
          <button className="link" disabled={!changed} onClick={() => setEdit({ categories: cfg.categories, numGenerate: cfg.numGenerate })}>
            discard edits
          </button>
          {state.configHistory.length > 0 && (
            <button className="link" onClick={() => update((s) => ({ ...s, config: s.configHistory.at(-1)!, configHistory: s.configHistory.slice(0, -1) }))}>
              revert to r3_{state.configHistory.length}
            </button>
          )}
        </div>
        {state.configHistory.length > 0 && (
          <details>
            <summary>Configuration versions</summary>
            {[...state.configHistory, cfg].map((c, i) => (
              <div key={i} className="small">
                <code>r3_{i + 1}</code>: generate {c.numGenerate} · {c.categories.map((x) => `${x.name} ${x.weight}`).join(', ')}
              </div>
            ))}
          </details>
        )}
      </div>
    </div>
  );
}
