import type { AppState } from '../../shared/types';

interface Props {
  state: AppState;
  currentEssayId: string | null;
  onSelect: (id: string) => void;
}

/** process 2: [human select] → current_essay_1 */
export default function EssayList({ state, currentEssayId, onSelect }: Props) {
  const nCriteria = state.rubric?.criteria.length ?? 0;
  return (
    <div className="essay-list">
      <h3>Essays</h3>
      <ul>
        {state.essays.map((e) => {
          const scored = Object.keys(state.scores[e.id] ?? {}).length;
          const fb = state.recordedFeedback.filter((f) => f.essayId === e.id).length;
          return (
            <li key={e.id} className={e.id === currentEssayId ? 'active' : ''} onClick={() => onSelect(e.id)}>
              <div className="title">
                {e.title}
                {state.baselineEssayId === e.id && <span className="pill baseline">baseline</span>}
              </div>
              <div className="meta muted">
                {e.student} · scored {scored}/{nCriteria} · {fb} feedback
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
