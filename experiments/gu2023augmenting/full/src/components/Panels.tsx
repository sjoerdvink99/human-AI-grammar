import { useState } from 'react';
import type { CriteriaRow, EvidenceCard, MitosisDetection, MitosisJudgment, PipelineStatus, Recommendations, RecommendationSettings, Region } from '../../shared/types';
import { DEFAULT_SETTINGS } from '../../shared/types';
import { thresholdFor } from '../../shared/recommend';

const STEP_LABELS: Record<string, string> = {
  decompose: 'Divide scan into tiles (tool decompose)',
  extract: 'Count nuclei (model_1 extract)',
  evaluate_proliferation: 'Proliferation probability (model_2 evaluate)',
  evaluate_mitosis: 'Detect mitoses (model_3 evaluate)',
  compose: 'Combine criteria (tool compose)',
  select: 'Select regions (tool select)',
  rank: 'Rank regions (tool rank)',
  translate: 'Explain regions (tool translate)',
};

/** Process 1 progress (generative steps: loading state, errors, retry). */
export function PipelineProgress({ status, onRetry }: { status: PipelineStatus; onRetry: () => void }) {
  return (
    <div className="card pipeline">
      <h3>Computing AI recommendations…</h3>
      <ol>
        {Object.keys(STEP_LABELS).map((k) => {
          const pr = status.progress[k];
          const active = status.step === k && status.state === 'running';
          const done = pr && pr.done >= pr.total && !active;
          return (
            <li key={k} className={done ? 'done' : active ? 'active' : ''}>
              <span>{STEP_LABELS[k]}</span>
              {pr && pr.total > 1 && (
                <span className="muted">
                  {' '}
                  {pr.done}/{pr.total} tiles
                </span>
              )}
              {active && <span className="spinner" />}
            </li>
          );
        })}
      </ol>
      {status.state === 'error' && (
        <div className="error">
          {status.error} <button onClick={onRetry}>Retry</button>
        </div>
      )}
    </div>
  );
}

/** Process 5 — [human specify] recommendation_settings. */
export function SettingsPanel({
  settings,
  onChange,
  threshold,
}: {
  settings: RecommendationSettings;
  onChange: (s: RecommendationSettings) => void;
  threshold: number;
}) {
  const slider = (key: keyof RecommendationSettings, label: string, hint: string) => (
    <label className="slider">
      <span>
        {label} <b>{settings[key].toFixed(2)}</b>
      </span>
      <input type="range" min={0} max={1} step={0.05} value={settings[key]} onChange={(e) => onChange({ ...settings, [key]: Number(e.target.value) })} />
      <small className="muted">{hint}</small>
    </label>
  );
  const changed = JSON.stringify(settings) !== JSON.stringify(DEFAULT_SETTINGS);
  return (
    <div className="card">
      <h3>
        Customize recommendations
        {changed && (
          <button className="link" onClick={() => onChange(DEFAULT_SETTINGS)}>
            reset
          </button>
        )}
      </h3>
      {slider('wCells', 'Cellular count', 'importance of nuclei density')}
      {slider('wProlif', 'Proliferation probability', 'importance of model_2 score')}
      {slider('wMitosis', 'Mitosis count', 'importance of detected mitoses')}
      {slider('sensitivity', 'Mitosis detection sensitivity', `shows detections with p ≥ ${threshold.toFixed(2)}`)}
    </div>
  );
}

/** Ranked Local regions, each with its HPFs, with verbal explanations. */
export function RecommendationList({
  rec,
  selectedLocalId,
  selectedHpfId,
  onSelectLocal,
  onSelectHpf,
  version,
}: {
  rec: Recommendations;
  selectedLocalId?: string;
  selectedHpfId?: string;
  onSelectLocal: (r: Region) => void;
  onSelectHpf: (r: Region) => void;
  version: number;
}) {
  return (
    <div className="card">
      <h3>
        Recommended regions <span className="muted">v{version}</span>
      </h3>
      {rec.local.length === 0 && <p className="muted">No regions recommended with the current settings.</p>}
      <ul className="reclist">
        {rec.local.map((l) => (
          <li key={l.id} className={l.id === selectedLocalId ? 'sel' : ''}>
            <button className="recbtn" onClick={() => onSelectLocal(l)}>
              <span className="rank local">{l.rank}</span>
              <span>
                Local region · {l.mitosisCount} mitoses
                <small>{l.explanation}</small>
              </span>
            </button>
            {l.id === selectedLocalId && (
              <ul>
                {rec.hpf
                  .filter((h) => h.localId === l.id)
                  .map((h) => (
                    <li key={h.id} className={h.id === selectedHpfId ? 'sel' : ''}>
                      <button className="recbtn" onClick={() => onSelectHpf(h)}>
                        <span className="rank hpf">{h.rank}</span>
                        <span>
                          HPF · {h.mitosisCount} mitoses
                          <small>{h.explanation}</small>
                        </span>
                      </button>
                    </li>
                  ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** criteria_1 (artifact tabular) with the current combined score per tile. */
export function CriteriaTable({ criteria, threshold, hpf }: { criteria: CriteriaRow[]; threshold: number; hpf: Region[] }) {
  const [open, setOpen] = useState(false);
  const [sort, setSort] = useState<'tile' | 'cells' | 'prolif' | 'mit'>('mit');
  const rows = criteria
    .filter((c) => c.tissue)
    .map((c) => ({ ...c, mit: c.mitosisProbabilities.filter((p) => p >= threshold).length, rank: hpf.find((h) => h.tileIds[0] === c.tileId)?.rank }))
    .sort((a, b) =>
      sort === 'tile' ? a.tileId.localeCompare(b.tileId) : sort === 'cells' ? b.cellCount - a.cellCount : sort === 'prolif' ? b.proliferation - a.proliferation : b.mit - a.mit,
    );
  return (
    <div className="card">
      <h3>
        Criteria per tile{' '}
        <button className="link" onClick={() => setOpen(!open)}>
          {open ? 'hide' : 'show'}
        </button>
      </h3>
      {open && (
        <table className="criteria">
          <thead>
            <tr>
              <th onClick={() => setSort('tile')}>Tile</th>
              <th onClick={() => setSort('cells')}>Nuclei</th>
              <th onClick={() => setSort('prolif')}>Prolif.</th>
              <th onClick={() => setSort('mit')}>Mitoses</th>
              <th>HPF rank</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.tileId}>
                <td>{r.tileId}</td>
                <td>
                  <Bar v={r.cellCount / Math.max(1, ...rows.map((x) => x.cellCount))} label={String(r.cellCount)} />
                </td>
                <td>
                  <Bar v={r.proliferation} label={r.proliferation.toFixed(2)} />
                </td>
                <td>{r.mit}</td>
                <td>{r.rank ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Bar({ v, label }: { v: number; label: string }) {
  return (
    <span className="bar">
      <span style={{ width: `${Math.round(v * 100)}%` }} />
      <em>{label}</em>
    </span>
  );
}

/** Processes 3 and 4: selected cell, [human evaluate] judgment, evidence request and card. */
export function CellPanel({
  cell,
  judgment,
  onJudge,
  evidence,
  evidenceState,
  onExplain,
  onBack,
}: {
  cell: MitosisDetection;
  judgment?: MitosisJudgment;
  onJudge: (j: MitosisJudgment | null) => void;
  evidence?: EvidenceCard;
  evidenceState: 'idle' | 'loading' | 'error';
  onExplain: () => void;
  onBack: () => void;
}) {
  return (
    <div className="card">
      <h3>
        Suspected mitosis <span className="muted">{cell.id}</span>
      </h3>
      <p>
        AI probability <b>{Math.round(cell.probability * 100)}%</b>
      </p>
      <div className="judge">
        <span>Your decision:</span>
        <button className={judgment === 'mitotic' ? 'on mitotic' : ''} onClick={() => onJudge(judgment === 'mitotic' ? null : 'mitotic')}>
          Mitotic
        </button>
        <button className={judgment === 'non_mitotic' ? 'on non' : ''} onClick={() => onJudge(judgment === 'non_mitotic' ? null : 'non_mitotic')}>
          Not mitotic
        </button>
      </div>
      {!evidence && (
        <button onClick={onExplain} disabled={evidenceState === 'loading'}>
          {evidenceState === 'loading' ? 'Composing evidence…' : 'Explain AI finding'}
        </button>
      )}
      {evidenceState === 'error' && <div className="error">Could not load evidence.</div>}
      {evidence && <EvidenceCardView card={evidence} />}
      <button className="link" onClick={onBack}>
        ← back to field
      </button>
    </div>
  );
}

function EvidenceCardView({ card }: { card: EvidenceCard }) {
  return (
    <div className="evidence">
      <h4>Evidence</h4>
      <div className="ev-row">
        <div>
          <div className="muted">Classification probability</div>
          <div className="big">{Math.round(card.probability * 100)}%</div>
          <div className="prob">
            <span style={{ width: `${card.probability * 100}%` }} />
          </div>
        </div>
        <div>
          <div className="muted">Confidence</div>
          <div className={`conf ${card.confidence}`}>{card.confidence}</div>
        </div>
      </div>
      <div className="ev-imgs">
        <figure>
          <img src={card.cropUrl} alt="cell" />
          <figcaption>Cell</figcaption>
        </figure>
        <figure>
          <img src={card.saliencyUrl} alt="saliency" />
          <figcaption>Saliency map</figcaption>
        </figure>
      </div>
      {card.modelNote && <p className="muted">Model note: {card.modelNote}</p>}
    </div>
  );
}

export { thresholdFor };
