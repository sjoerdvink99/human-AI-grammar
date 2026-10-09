// A collection (…)* of generated candidates; [human select] picks one.
import { svgDataUrl } from '../shared/svg.ts';
import type { Batch } from '../useCandidates.ts';

interface Props {
  batch: Batch | null;
  selectLabel: string;
  onSelect: (svg: string, index: number) => void;
  onRetry: (index: number) => void;
  onRegenerate: () => void;
  onDiscard: () => void;
  checker?: boolean;
}

export function CandidateGrid({ batch, selectLabel, onSelect, onRetry, onRegenerate, onDiscard, checker }: Props) {
  if (!batch) return null;
  const busy = batch.slots.some((s) => s.status === 'loading');
  return (
    <section className="panel candidates">
      <header>
        <h3>{batch.label}</h3>
        <div className="row">
          <button onClick={onRegenerate} disabled={busy}>
            ↻ Regenerate
          </button>
          <button className="ghost" onClick={onDiscard}>
            Discard
          </button>
        </div>
      </header>
      <div className="grid">
        {batch.slots.map((s, i) => (
          <div key={i} className={`cand ${s.status}`}>
            {s.status === 'loading' && (
              <div className="placeholder">
                <div className="spinner" />
                <span>Painting candidate {i + 1}…</span>
              </div>
            )}
            {s.status === 'error' && (
              <div className="placeholder err">
                <span>{s.error}</span>
                <button onClick={() => onRetry(i)}>Retry</button>
              </div>
            )}
            {s.status === 'done' && s.svg && (
              <>
                <img className={checker ? 'checker' : ''} src={svgDataUrl(s.svg)} alt={`candidate ${i + 1}`} />
                <button className="primary" onClick={() => onSelect(s.svg!, i)}>
                  {selectLabel}
                </button>
              </>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
