// recommended_keywords + keyword_importance. Click → inspected_keyword (process 5);
// "+" → chosen_keywords (process 1, human select).
import type { Keyword } from '../../../shared/types';
import { CLUSTER_COLORS } from '../lib/details';

interface Props {
  keywords: Keyword[];
  inspected: string | null;
  chosen: string[];
  onInspect: (k: string | null) => void;
  onChoose: (k: string) => void;
  matchCount: number;
}

export function KeywordPanel({ keywords, inspected, chosen, onInspect, onChoose, matchCount }: Props) {
  const max = Math.max(1e-6, ...keywords.map((k) => k.importance));
  return (
    <section className="panel">
      <h3>Recommended keywords</h3>
      <p className="hint">From similar DiffusionDB prompts. Bar = importance. Click to highlight images; + to use.</p>
      {inspected && (
        <div className="row hint">
          Highlighting “{inspected}” · {matchCount} images
          <button onClick={() => onInspect(null)}>Clear</button>
        </div>
      )}
      <ul className="kwlist">
        {keywords.map((k) => (
          <li key={k.text} className={inspected === k.text ? 'active' : ''}>
            <button className="kwtext" onClick={() => onInspect(inspected === k.text ? null : k.text)} title={`${k.count} prompts`}>
              {k.clusterIds.map((c) => (
                <span key={c} className="dot" style={{ background: CLUSTER_COLORS[c % CLUSTER_COLORS.length] }} />
              ))}
              {k.text}
            </button>
            <span className="bar"><span style={{ width: `${(k.importance / max) * 100}%` }} /></span>
            <button className="add" disabled={chosen.includes(k.text)} onClick={() => onChoose(k.text)}>+</button>
          </li>
        ))}
        {!keywords.length && <li className="hint">No keywords yet.</li>}
      </ul>
    </section>
  );
}
