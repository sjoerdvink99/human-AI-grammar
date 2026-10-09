import type { CandidateEntity } from '../../shared/types';

type Suggestion = CandidateEntity & { score: number; coEntities: string[] };

interface Props {
  suggestions: Suggestion[];
  nodeCount: number;
  onAdd: (s: Suggestion) => void;
  onDone: () => void;
}

/** Process 2 side panel: [tool_1 match] → [human select] → [tool_1 modify], repeated. */
export function EntitiesPanel({ suggestions, nodeCount, onAdd, onDone }: Props) {
  return (
    <div className="panel">
      <h3>2 · Expand entity annotations</h3>
      <p className="hint">
        Recommended concepts appear in the same sentences as concepts already in the graph ({nodeCount}). Click one (here or
        in the transcript) to add it. Recommendations update as you annotate.
      </p>
      {suggestions.length === 0 ? (
        <p className="hint">No more recommendations — every co-occurring candidate is annotated.</p>
      ) : (
        <ul className="suggestions">
          {suggestions.map((s) => (
            <li key={s.id}>
              <button className="suggestion" onClick={() => onAdd(s)}>
                <span className="plus">+</span>
                <span className="s-label">{s.label}</span>
                <span className="s-meta" title={`co-occurs with ${s.coEntities.join(', ')}`}>
                  with {s.coEntities.slice(0, 2).join(', ')}
                  {s.coEntities.length > 2 ? '…' : ''} · {s.score}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button className="primary" onClick={onDone}>
        Done annotating entities →
      </button>
    </div>
  );
}
