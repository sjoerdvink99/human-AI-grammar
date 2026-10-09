// Processes 2–5 and 8: constraints, exploration_previews, alteration_previews, apply / branch / see similar / hide.
import { useStore } from '../state/store';
import { ChartView } from '../render/ChartView';
import { describeAtom } from '../grammar/translate';
import type { Suggestion } from '../types';
import { FormalRule } from './FormalRule';

function ScoreBars({ s }: { s: Suggestion }) {
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <div className="scores" title={s.score.notes.join(' · ')}>
      <div className="score-row">
        <span>Insight</span>
        <div className="bar">
          <div style={{ width: pct(s.score.preservation) }} className="fill good" />
        </div>
        <span className="num">{pct(s.score.preservation)}</span>
      </div>
      <div className="score-row">
        <span>Density</span>
        <div className="bar">
          <div style={{ width: pct(s.score.density) }} className="fill warn" />
        </div>
        <span className="num">{pct(s.score.density)}</span>
      </div>
    </div>
  );
}

function SuggestionCard({ s, onSimilar, onHide, compact }: { s: Suggestion; onSimilar?: () => void; onHide?: () => void; compact?: boolean }) {
  const data = useStore((st) => st.dataset)!;
  const apply = useStore((st) => st.applySuggestion);
  const branch = useStore((st) => st.branchSuggestion);
  const width = compact ? 150 : 250;
  const scale = Math.min(width / s.design.width, (compact ? 150 : 210) / s.design.height);
  return (
    <div className={`suggestion ${s.kind}`}>
      <div className="preview">
        <ChartView design={s.design} data={data} scale={scale} />
      </div>
      <div className="atoms">
        {s.atoms.map((a) => (
          <span key={a} className="chip">
            {describeAtom(a)}
          </span>
        ))}
      </div>
      <ScoreBars s={s} />
      <details className="rules">
        <summary>rules</summary>
        {s.rules.map((r, i) => (
          <div key={i}>
            <FormalRule rule={r} />
          </div>
        ))}
      </details>
      <div className="actions">
        <button className="btn small primary" onClick={() => apply(s)} title="Replace the artboard's design (previous version is kept)">
          Apply
        </button>
        <button className="btn small" onClick={() => branch(s)} title="Copy into a new artboard">
          Branch
        </button>
        {onSimilar && (
          <button className="btn small" onClick={onSimilar}>
            See similar
          </button>
        )}
        {onHide && (
          <button className="btn small ghost" onClick={onHide} title="Hide and exclude its unique transformations from future searches">
            Hide
          </button>
        )}
      </div>
    </div>
  );
}

function ConstraintsEditor() {
  const c = useStore((s) => s.constraints);
  const set = useStore((s) => s.setConstraints);
  const toggle = (k: keyof typeof c, label: string) => (
    <label className="check">
      <input type="checkbox" checked={c[k] as boolean} onChange={(e) => set({ [k]: e.target.checked })} />
      {label}
    </label>
  );
  return (
    <details className="constraints">
      <summary>Constraints {c.excluded.length > 0 && <span className="muted">· {c.excluded.length} excluded</span>}</summary>
      <div className="row wrap">
        {toggle('allowTranspose', 'transpose')}
        {toggle('allowDataReduction', 'reduce data')}
        {toggle('allowRemoveLegend', 'remove legend')}
        {toggle('allowRemoveAnnotations', 'remove annotations')}
        {toggle('allowChartTypeChange', 'change chart type')}
      </div>
      <label>
        Max transformations per suggestion
        <select value={c.maxTransformations} onChange={(e) => set({ maxTransformations: Number(e.target.value) })}>
          {[1, 2, 3, 4].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
    </details>
  );
}

export function Recommendations() {
  const ex = useStore((s) => s.exploration);
  const alt = useStore((s) => s.alteration);
  const artboards = useStore((s) => s.artboards);
  const seeSimilar = useStore((s) => s.seeSimilar);
  const moreSimilar = useStore((s) => s.moreSimilar);
  const closeAlt = useStore((s) => s.closeAlteration);
  const hide = useStore((s) => s.hideSuggestion);
  const explore = useStore((s) => s.explore);
  const target = artboards.find((a) => a.id === ex?.artboardId);
  const visible = ex ? ex.suggestions.filter((s) => !ex.hidden.includes(s.id)) : [];

  return (
    <section className="panel">
      <h3>Recommendations {target && <span className="muted">· {target.name}</span>}</h3>
      <ConstraintsEditor />
      {!ex && <p className="muted">Add a responsive artboard or press “Suggest designs” on an artboard.</p>}
      {ex?.loading && <div className="loading">Solving for responsive transformations…</div>}
      {ex?.error && (
        <div className="error">
          {ex.error} <button className="btn small" onClick={() => explore(ex.artboardId)}>Retry</button>
        </div>
      )}
      {ex && !ex.loading && !ex.error && visible.length === 0 && (
        <p className="muted">No suggestions satisfy the current constraints. Relax constraints or unhide entries in the history.</p>
      )}
      {ex && !ex.loading && ex.hidden.length > 0 && (
        <button className="btn small ghost" onClick={() => explore(ex.artboardId)}>
          ↻ Search again with updated constraints
        </button>
      )}
      <div className="suggestions">
        {visible.map((s, i) => (
          <div key={s.id} className={alt?.focus.id === s.id ? 'focus-group' : ''}>
            <div className="rank">#{i + 1}</div>
            <SuggestionCard s={s} onSimilar={() => seeSimilar(s)} onHide={() => hide(s)} />
            {alt?.focus.id === s.id && (
              <div className="alterations">
                <div className="alt-head">
                  <strong>Similar designs</strong>
                  <button className="icon" onClick={closeAlt} title="Close">
                    ×
                  </button>
                </div>
                {alt.rounds.map((round, ri) => (
                  <div key={ri} className="alt-round">
                    <div className="muted">Round {ri + 1}</div>
                    <div className="alt-grid">
                      {round.map((a) => (
                        <SuggestionCard key={a.id} s={a} compact />
                      ))}
                    </div>
                  </div>
                ))}
                {alt.loading && <div className="loading">Searching subtle alterations…</div>}
                {alt.error && <div className="error">{alt.error}</div>}
                {alt.exhausted && <p className="muted">No further alterations for this design.</p>}
                {!alt.loading && !alt.exhausted && (
                  <button className="btn small" onClick={moreSimilar}>
                    More similar
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
