// P3: r3_2 + r5 -> [human specify] r13 -> [tool assign] r14 -> [tool translate] r15
//     -> [human select] r16 -> [tool extract] r17 -> [tool translate] r18
import { useMemo, useState } from 'react';
import { NUMERIC_FEATURES, type GroupSpec, type GroupStat } from '../../shared/types.ts';
import { matchVariants } from '../../shared/similarity.ts';
import { assignGroups, groupStats } from '../../shared/grouping.ts';
import { Code } from '../components/Code.tsx';
import { CAT } from '../components/Scatter.tsx';
import { type AppState, currentVariants } from '../state.ts';

export function GroupTab({ state }: { state: AppState }) {
  const variants = useMemo(() => currentVariants(state).filter((v) => !v.parseError), [state.versions]);
  const matches = useMemo(() => matchVariants(variants, state.seed.code), [variants, state.seed.code]); // r5 (shared with P2)
  const [spec, setSpec] = useState<GroupSpec>({ method: 'medoids', k: 3, threshold: 0.5, feature: 'usesRegex' }); // r13
  const [labels, setLabels] = useState<Record<string, string> | null>(null); // r14
  const [picked, setPicked] = useState<string[]>([]); // r16
  const [stats, setStats] = useState<GroupStat[] | null>(null); // r17

  if (variants.length < 2) return <p className="panel hint">Generate at least two valid variants first.</p>;

  const groups = labels ? [...new Set(Object.values(labels))].sort() : [];
  const maxSize = Math.max(1, ...groups.map((g) => Object.values(labels!).filter((l) => l === g).length));

  return (
    <div className="stack">
      <section className="panel">
        <h2>
          Grouping rule <span className="id">r13</span>
        </h2>
        <div className="row controls">
          <label>
            method
            <select value={spec.method} onChange={(e) => setSpec({ ...spec, method: e.target.value as GroupSpec['method'] })}>
              <option value="medoids">k clusters (k-medoids on similarity)</option>
              <option value="threshold">link variants above a similarity threshold</option>
              <option value="feature">by code feature</option>
            </select>
          </label>
          {spec.method === 'medoids' && (
            <label>
              k
              <input type="number" min={1} max={variants.length} value={spec.k} onChange={(e) => setSpec({ ...spec, k: Number(e.target.value) })} />
            </label>
          )}
          {spec.method === 'threshold' && (
            <label>
              threshold {spec.threshold.toFixed(2)}
              <input type="range" min={0} max={1} step={0.05} value={spec.threshold} onChange={(e) => setSpec({ ...spec, threshold: Number(e.target.value) })} />
            </label>
          )}
          {spec.method === 'feature' && (
            <label>
              feature
              <select value={spec.feature} onChange={(e) => setSpec({ ...spec, feature: e.target.value as GroupSpec['feature'] })}>
                <option value="usesRegex">uses regular expressions</option>
                <option value="loops">number of loops</option>
                <option value="calls">called functions</option>
              </select>
            </label>
          )}
          <button
            className="primary"
            onClick={() => {
              setLabels(assignGroups(variants, matches, spec));
              setPicked([]);
              setStats(null);
            }}
          >
            Assign groups
          </button>
        </div>
      </section>

      {labels && (
        <section className="panel">
          <h2>
            Groups <span className="id">r14 → r15</span>
          </h2>
          <p className="hint">Click groups to pick them <span className="id">r16</span>, then compare.</p>
          <div className="cards">
            {groups.map((g, gi) => {
              const members = variants.filter((v) => labels[v.id] === g);
              const sel = picked.includes(g);
              return (
                <div key={g} className={`card group ${sel ? 'picked' : ''}`} onClick={() => setPicked(sel ? picked.filter((p) => p !== g) : [...picked, g])}>
                  <div className="card-h">
                    <span className="swatch" style={{ background: CAT[gi % CAT.length] }} />
                    <b>{g}</b>
                    <span className="small">{members.length} variants</span>
                  </div>
                  <div className="bar" style={{ width: `${(100 * members.length) / maxSize}%`, background: CAT[gi % CAT.length] }} />
                  <div className="chips">
                    {members.map((m) => (
                      <span key={m.id} className="tag">
                        {m.id}
                      </span>
                    ))}
                  </div>
                  <Code code={members[0].code} maxHeight={140} />
                </div>
              );
            })}
          </div>
          <button className="primary" disabled={!picked.length} onClick={() => setStats(groupStats(variants, labels, picked, matches.simToSeed))}>
            Compare {picked.length} picked group{picked.length === 1 ? '' : 's'}
          </button>
        </section>
      )}

      {stats && (
        <section className="panel">
          <h2>
            Group comparison <span className="id">r17 → r18</span>
          </h2>
          <div className="two-col">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>group</th>
                    <th>size</th>
                    {NUMERIC_FEATURES.map((f) => (
                      <th key={f}>{f}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {stats.map((s) => (
                    <tr key={s.group}>
                      <td>{s.group}</td>
                      <td>{s.size}</td>
                      {NUMERIC_FEATURES.map((f) => (
                        <td key={f}>{s.means[f].toFixed(f === 'simToSeed' ? 2 : 1)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <GroupChart stats={stats} colorOf={(g) => CAT[groups.indexOf(g) % CAT.length]} />
          </div>
        </section>
      )}
    </div>
  );
}

/** r18: grouped horizontal bars, one block per feature, bar length relative to the largest group mean. */
function GroupChart({ stats, colorOf }: { stats: GroupStat[]; colorOf: (g: string) => string }) {
  const rowH = 14;
  const blockH = stats.length * rowH + 22;
  const W = 420;
  const L = 90;
  return (
    <svg viewBox={`0 0 ${W} ${NUMERIC_FEATURES.length * blockH}`} className="chart">
      {NUMERIC_FEATURES.map((f, fi) => {
        const max = Math.max(1e-9, ...stats.map((s) => s.means[f]));
        return (
          <g key={f} transform={`translate(0,${fi * blockH})`}>
            <text x={0} y={14} className="axis-label">
              {f}
            </text>
            {stats.map((s, si) => {
              const w = ((W - L - 50) * s.means[f]) / max;
              return (
                <g key={s.group} transform={`translate(${L},${4 + si * rowH})`}>
                  <rect width={Math.max(1, w)} height={rowH - 3} rx={2} fill={colorOf(s.group)}>
                    <title>{`${s.group}: ${s.means[f].toFixed(2)}`}</title>
                  </rect>
                  <text x={w + 4} y={rowH - 4} className="pt-label">
                    {s.group} {s.means[f].toFixed(f === 'simToSeed' ? 2 : 1)}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}
