// Process 5: r7_2 + r8* → extract r19 → translate r20 → translate r21 (world-lines view) → specify r22 → r21_2.
import { useMemo, useState } from 'react';
import { METRIC_LABEL } from '../../shared/types.ts';
import { useStore } from '../store.ts';
import { extractBranchSeries, flattenTree, translateBranchProfiles, type ColorBy } from '../tools/tool1.ts';
import { fmt } from '../components/charts.tsx';

const COLOR_BY: { key: ColorBy; label: string }[] = [
  { key: 'area', label: METRIC_LABEL.area },
  { key: 'volume', label: METRIC_LABEL.volume },
  { key: 'maxDepth', label: METRIC_LABEL.maxDepth },
  { key: 'spread', label: 'Ensemble spread (CV of volume)' },
];

function ramp(t: number, key: ColorBy): string {
  // sequential ramps: blues for magnitudes, oranges for uncertainty
  const [a, b] = key === 'spread' ? [[253, 236, 214], [179, 74, 10]] : [[232, 241, 252], [16, 62, 140]];
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return `rgb(${c.join(',')})`;
}

export function WorldLinesPanel() {
  const { tree, results, focusedNode, set } = useStore();
  const [colorBy, setColorBy] = useState<ColorBy>('area'); // r22
  const series = useMemo(() => extractBranchSeries(tree, results), [tree, results]); // r19
  const profiles = useMemo(() => translateBranchProfiles(series), [series]); // r20
  const byId = Object.fromEntries(profiles.map((p) => [p.scenarioId, p]));
  const rows = flattenTree(tree);
  if (rows.length === 0) return <p className="hint">No scenarios yet.</p>;

  const T = Math.max(1, ...profiles.map((p) => p.raw.area.length));
  const labelW = 200;
  const stripW = 480;
  const rowH = 32;
  const cw = stripW / T;
  const allRaw = profiles.flatMap((p) => p.raw[colorBy]);
  const lo = allRaw.length ? Math.min(...allRaw) : 0;
  const hi = allRaw.length ? Math.max(...allRaw) : 1;
  const rowIndex = Object.fromEntries(rows.map((r, i) => [r.id, i]));

  return (
    <div className="analysis">
      <div className="row controls" role="radiogroup" aria-label="Colour by">
        <strong>Colour by</strong>
        {COLOR_BY.map((c) => (
          <button key={c.key} className={`small ${colorBy === c.key ? 'active' : ''}`} onClick={() => setColorBy(c.key)}>
            {c.label}
          </button>
        ))}
      </div>
      {/* r21 world-lines view */}
      <svg viewBox={`0 0 ${labelW + stripW + 10} ${rows.length * rowH + 40}`} width="100%" className="worldlines">
        {rows.map(({ id, depth }, i) => {
          const parent = tree.scenarios[id].parentId;
          if (!parent || rowIndex[parent] == null) return null;
          const py = rowIndex[parent] * rowH + rowH / 2;
          const x = 10 + (depth - 1) * 16 + 4;
          return <path key={'c' + id} d={`M${x},${py + 6} V${i * rowH + rowH / 2} H${x + 10}`} fill="none" stroke="#9aa3b1" />;
        })}
        {rows.map(({ id, depth }, i) => {
          const p = byId[id];
          const y = i * rowH;
          const name = tree.scenarios[id].spec.name;
          return (
            <g key={id} onClick={() => set({ focusedNode: id })} style={{ cursor: 'pointer' }}>
              <rect x={0} y={y} width={labelW + stripW} height={rowH} fill={focusedNode === id ? '#eef4ff' : 'transparent'} />
              <text x={10 + depth * 16} y={y + rowH / 2 + 4} className="tick">
                {name.length > 30 ? '…' + name.slice(-29) : name}
              </text>
              {p ? (
                p.norm[colorBy].map((v, t) => (
                  <rect key={t} x={labelW + t * cw} y={y + 4} width={cw + 0.3} height={rowH - 8} fill={ramp(v, colorBy)}>
                    <title>{`${name} — step ${t}: ${fmt(p.raw[colorBy][t])} (${p.runs} runs)`}</title>
                  </rect>
                ))
              ) : (
                <text x={labelW} y={y + rowH / 2 + 4} className="tick muted">
                  waiting for results…
                </text>
              )}
            </g>
          );
        })}
        <g transform={`translate(${labelW} ${rows.length * rowH + 8})`}>
          {Array.from({ length: 40 }, (_, k) => (
            <rect key={k} x={(k / 40) * 200} width={5.2} height={10} fill={ramp(k / 39, colorBy)} />
          ))}
          <text x={0} y={24} className="tick">
            {fmt(lo)}
          </text>
          <text x={200} y={24} textAnchor="end" className="tick">
            {fmt(hi)}
          </text>
          <text x={stripW} y={10} textAnchor="end" className="tick">
            time → ({T} steps)
          </text>
        </g>
      </svg>
      <p className="muted small-text">Each lane is a scenario (mean over its members); branches are drawn under the scenario they came from. Click a lane to select it in the run tree.</p>
    </div>
  );
}
