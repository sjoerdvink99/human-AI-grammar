import { useMemo } from 'react';
import type { CandidateEntity, KnowledgeGraph } from '../types.ts';
import { matchEntitySuggestions } from '../tools/tool1.ts';

interface Props {
  candidates: CandidateEntity[];
  kg: KnowledgeGraph;
  onAdd: (candidate: CandidateEntity) => void;
}

/** Process 2: [tool_1 match] entity_suggestions → [human select] selected_entity → [tool_1 modify]; loops. */
export function EntityPanel({ candidates, kg, onAdd }: Props) {
  // entity_suggestions_1* — recomputed whenever the graph changes (closing the loop).
  const suggestions = useMemo(() => matchEntitySuggestions(candidates, kg), [candidates, kg]);
  return (
    <div className="panel">
      <h2>2 · Add entities</h2>
      <p className="hint">Suggestions are candidate entities not yet in the graph, ranked by overlap with what is already there. Click one to add it.</p>
      {suggestions.length === 0 && <div className="muted">No more candidate entities to suggest.</div>}
      <ul className="suggestions">
        {suggestions.map((s) => {
          const c = candidates.find((x) => x.id === s.candidateId)!;
          return (
            <li key={s.candidateId} onClick={() => onAdd(c)} title={c.description}>
              <span className="plus">+</span>
              <div>
                <strong>{s.name}</strong>
                <div className="muted small">{s.reason}</div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
