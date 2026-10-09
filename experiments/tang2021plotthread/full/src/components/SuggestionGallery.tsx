import type { Layout, LayoutAction, StoryScript } from '../shared/types.ts';
import { describeConstraint } from '../shared/gestures.ts';
import { layoutSimilarity } from '../shared/action.ts';
import { StorylineView } from './StorylineView.tsx';

export interface Suggestion {
  layout: Layout;
  action: LayoutAction;
  step: number;
}

/** suggested_layouts (artifact visual)*: gallery; clicking a card is the human select of process 3. */
export function SuggestionGallery(props: {
  script: StoryScript;
  suggestions: Suggestion[];
  userLayout: Layout;
  chosenId: string | null;
  running: boolean;
  limit: number;
  onChoose: (s: Suggestion) => void;
}) {
  const { script, suggestions } = props;
  const name = (id: string) => script.characters.find((c) => c.id === id)?.name ?? id;
  return (
    <div className="gallery">
      {suggestions.map((s) => (
        <button
          key={s.layout.id}
          className={`card ${props.chosenId === s.layout.id ? 'chosen' : ''}`}
          onClick={() => props.onChoose(s)}
          title={s.action.rationale ?? ''}
        >
          <div className="card-head">
            <b>#{s.step}</b> <span>{describeConstraint(s.action, name)}</span>
          </div>
          <div className="thumb">
            <StorylineView layout={s.layout} script={script} compact />
          </div>
          <div className="card-meta">
            ✕ {s.layout.metrics.crossings} · ∿ {s.layout.metrics.wiggles} · ↕ {s.layout.metrics.height} · match{' '}
            {Math.round(layoutSimilarity(props.userLayout, s.layout) * 100)}%
          </div>
          {s.action.rationale && <div className="card-why">{s.action.rationale}</div>}
        </button>
      ))}
      {props.running && (
        <div className="card placeholder">
          <div className="spinner" />
          <div>Agent choosing action {suggestions.length + 1} of {props.limit}…</div>
        </div>
      )}
      {!props.running && suggestions.length === 0 && <div className="empty">No suggestions yet. Shape your layout, then ask the agent for alternatives.</div>}
    </div>
  );
}
