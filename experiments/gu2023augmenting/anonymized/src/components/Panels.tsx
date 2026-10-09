import { useMemo, useState } from 'react';
import {
  Criteria,
  FEATURE_LABELS,
  FEATURE_NAMES,
  FeatureName,
  Judgement,
  Region,
  Snapshot,
  SnapshotLayer,
  TileTable,
} from '../../shared/types.ts';
import { heatColor } from '../lib/color.ts';

/** r6 — the tile table. */
export function TablePanel({ table, hoverTile, onHoverTile }: { table: TileTable; hoverTile: string | null; onHoverTile: (id: string | null) => void }) {
  const [sortKey, setSortKey] = useState<string>('priority');
  const rows = useMemo(() => {
    const val = (r: TileTable[number]) =>
      sortKey === 'priority' ? r.priority : sortKey === 'interest' ? r.interest : sortKey === 'tile' ? -(r.row * 100 + r.col) : r.features[sortKey as FeatureName];
    return [...table].sort((a, b) => val(b) - val(a));
  }, [table, sortKey]);
  const th = (key: string, label: string) => (
    <th className={sortKey === key ? 'sorted' : ''} onClick={() => setSortKey(key)} title="Sort">
      {label}
    </th>
  );
  return (
    <div className="table-wrap">
      <table className="tile-table">
        <thead>
          <tr>
            {th('tile', 'tile')}
            {FEATURE_NAMES.map((f) => th(f, FEATURE_LABELS[f]))}
            {th('interest', 'interest (model_2)')}
            {th('priority', 'priority (model_3)')}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.tileId} className={hoverTile === r.tileId ? 'hover' : ''} onMouseEnter={() => onHoverTile(r.tileId)} onMouseLeave={() => onHoverTile(null)} title={r.reason}>
              <td>
                r{r.row + 1}c{r.col + 1}
              </td>
              {FEATURE_NAMES.map((f) => (
                <td key={f} className="num">
                  <Bar v={r.features[f]} />
                </td>
              ))}
              <td className="num">
                <Bar v={r.interest} />
              </td>
              <td className="num">
                <Bar v={r.priority} heat />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Bar({ v, heat }: { v: number; heat?: boolean }) {
  return (
    <span className="bar">
      <span className="bar-fill" style={{ width: `${v * 100}%`, background: heat ? heatColor(v) : undefined }} />
      <span className="bar-val">{v.toFixed(2)}</span>
    </span>
  );
}

/** Process 5 — [human specify] r21 criteria. */
export function CriteriaPanel({ initial, onApply, versions, current, onSwitch }: {
  initial: Criteria;
  onApply: (c: Criteria) => void;
  versions: { version: number; criteria: Criteria; counts: string }[];
  current: number;
  onSwitch: (v: number) => void;
}) {
  const [c, setC] = useState<Criteria>(initial);
  return (
    <div className="criteria">
      <p className="hint">Set your own criteria for which regions the system proposes. Applying re-selects and re-ranks candidates at all three levels.</p>
      <label>
        Minimum region priority <b>{c.minScore.toFixed(2)}</b>
        <input type="range" min={0} max={1} step={0.05} value={c.minScore} onChange={(e) => setC({ ...c, minScore: Number(e.target.value) })} />
      </label>
      <label>
        Candidates per level (per parent region) <b>{c.topK}</b>
        <input type="range" min={1} max={8} step={1} value={c.topK} onChange={(e) => setC({ ...c, topK: Number(e.target.value) })} />
      </label>
      <label className="row">
        <input type="checkbox" checked={!!c.minFeature} onChange={(e) => setC({ ...c, minFeature: e.target.checked ? { feature: 'irregularity', value: 0.5 } : null })} />
        Require a tile with feature
      </label>
      {c.minFeature && (
        <div className="feature-req">
          <select value={c.minFeature.feature} onChange={(e) => setC({ ...c, minFeature: { ...c.minFeature!, feature: e.target.value as FeatureName } })}>
            {FEATURE_NAMES.map((f) => (
              <option key={f} value={f}>
                {FEATURE_LABELS[f]}
              </option>
            ))}
          </select>
          ≥ <b>{c.minFeature.value.toFixed(2)}</b>
          <input type="range" min={0} max={1} step={0.05} value={c.minFeature.value} onChange={(e) => setC({ ...c, minFeature: { ...c.minFeature!, value: Number(e.target.value) } })} />
        </div>
      )}
      <button className="primary" onClick={() => onApply(c)}>
        Apply criteria
      </button>
      <h4>Candidate versions</h4>
      <ul className="versions">
        {versions.map((v) => (
          <li key={v.version} className={v.version === current ? 'current' : ''}>
            <button onClick={() => onSwitch(v.version)}>v{v.version}</button>
            <span>
              min {v.criteria.minScore.toFixed(2)}, top {v.criteria.topK}
              {v.criteria.minFeature ? `, ${FEATURE_LABELS[v.criteria.minFeature.feature]} ≥ ${v.criteria.minFeature.value.toFixed(2)}` : ''} — {v.counts}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Process 3 — [human evaluate] r18. */
export function ReviewControls({ value, onJudge }: { value?: Judgement; onJudge: (j: Judgement) => void }) {
  const opts: { j: Judgement; label: string }[] = [
    { j: 'agree', label: '✓ Agree — worth attention' },
    { j: 'disagree', label: '✗ Disagree — not relevant' },
    { j: 'unsure', label: '? Unsure' },
  ];
  return (
    <div className="judge">
      {opts.map((o) => (
        <button key={o.j} className={`judge-${o.j} ${value === o.j ? 'active' : ''}`} onClick={() => onJudge(o.j)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Process 4 — [human select] r19 + gallery of r20 snapshots. */
export function SnapshotPanel({ fine, onCompose, snapshots, busy }: { fine: Region | null; onCompose: (l: SnapshotLayer) => void; snapshots: Snapshot[]; busy: boolean }) {
  const [layer, setLayer] = useState<SnapshotLayer>('both');
  return (
    <div className="snapshots">
      {fine ? (
        <>
          <div className="seg">
            {(['heatmap', 'outline', 'both'] as SnapshotLayer[]).map((l) => (
              <button key={l} className={layer === l ? 'active' : ''} onClick={() => setLayer(l)}>
                {l}
              </button>
            ))}
          </div>
          <button className="primary" disabled={busy} onClick={() => onCompose(layer)}>
            Create snapshot of tile r{fine.row + 1}c{fine.col + 1}
          </button>
        </>
      ) : (
        <p className="hint">Pick a fine region to create a snapshot.</p>
      )}
      {snapshots.map((s) => (
        <figure key={s.id}>
          <img src={s.dataUrl} alt={s.caption} />
          <figcaption>
            {s.caption}{' '}
            <a href={s.dataUrl} download={`snapshot-${s.regionId}-${s.id}.png`}>
              download
            </a>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
