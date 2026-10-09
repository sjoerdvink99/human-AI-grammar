import { conceptColor } from '../lib/colors';
import type { Concept, ConceptFeatures, ConceptQuality } from '../lib/types';

interface Props {
  concepts: Concept[] | null; // r4
  features: ConceptFeatures | null; // r5
  quality: ConceptQuality[] | null; // r6
  modelState: { loading: boolean; error?: string };
  compact?: boolean;
  onExtract: () => void; // [model_1 extract]
  onWeights: (w: number[]) => void; // [human modify] r5_1 → r5_2
  onBuild: () => void;
}

export function ConceptPanel({ concepts, features, quality, modelState, compact, onExtract, onWeights, onBuild }: Props) {
  return (
    <div className={'panel concepts' + (compact ? ' compact' : '')}>
      <div className="panel-head">
        <h2>Concepts</h2>
        <button className={concepts ? 'ghost' : ''} disabled={modelState.loading} onClick={onExtract}>
          {modelState.loading ? 'Extracting…' : concepts ? 'Regenerate' : 'Extract concepts with model →'}
        </button>
      </div>
      {modelState.loading && <p className="muted pulse">The model is reading the key phrases and proposing concepts…</p>}
      {modelState.error && (
        <p className="error">
          Concept extraction failed: {modelState.error} <button className="link" onClick={onExtract}>Try again</button>
        </p>
      )}
      {concepts && features && quality && (
        <>
          {!compact && (
            <p className="muted">
              Each concept is scored in every document by its keywords. Tune the weights (0 removes a concept);
              coverage and distinctiveness update as you go.
            </p>
          )}
          <ul className="concept-list">
            {concepts.map((c, j) => {
              const q = quality[j];
              const w = features.weights[j];
              return (
                <li key={c.id} className={w === 0 ? 'off' : ''}>
                  <div className="concept-head">
                    <span className="swatch" style={{ background: conceptColor(j) }} />
                    <strong>{c.name}</strong>
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.1}
                      value={w}
                      aria-label={`weight of ${c.name}`}
                      onChange={(e) => onWeights(features.weights.map((x, k) => (k === j ? Number(e.target.value) : x)))}
                    />
                    <span className="num weight">{w.toFixed(1)}×</span>
                  </div>
                  {!compact && <div className="muted small">{c.description}</div>}
                  <div className="kw small">{c.keywords.join(' · ')}</div>
                  <div className="bars">
                    <Bar label="coverage" value={q.coverage} />
                    <Bar label="distinct" value={q.distinctiveness} />
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="row">
            <button disabled={features.weights.every((w) => w === 0)} onClick={onBuild}>
              {compact ? 'Rebuild clusters from these weights' : 'Build clusters & explanation →'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div className="bar" title={`${label}: ${(value * 100).toFixed(0)}%`}>
      <span className="bar-label">{label}</span>
      <span className="bar-track">
        <span className="bar-fill" style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
      </span>
      <span className="num">{(value * 100).toFixed(0)}%</span>
    </div>
  );
}
