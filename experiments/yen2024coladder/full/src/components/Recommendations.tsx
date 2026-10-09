// Next-step recommendations (process 4): recommendations* → [human select].
import { useStore } from '../store.ts';
import { flatten } from '../tool1/tree.ts';

export function Recommendations() {
  const rec = useStore((s) => s.recommendations);
  const index = useStore((s) => (rec ? flatten(s.tree).find((f) => f.block.id === rec.afterId)?.index : undefined));
  const empty = useStore((s) => (rec ? !s.tree.blocks[rec.afterId]?.text.trim() : false));
  const busy = useStore((s) => !!s.busy);
  const { selectRecommendation, dismissRecommendations } = useStore.getState();
  if (!rec) return null;
  return (
    <div className="recs">
      <div className="recs-head">
        <b>Suggested next steps</b>
        <span className="muted">{empty ? `fill block ${index ?? ''}` : `add after block ${index ?? ''}`}</span>
        <span className="spacer" />
        <button className="link" onClick={dismissRecommendations}>dismiss</button>
      </div>
      {rec.loading && <div className="muted shimmer">Thinking about what comes next…</div>}
      {rec.error && <div className="error-inline">{rec.error}</div>}
      <ol>
        {rec.items.map((r, i) => (
          <li key={i}>
            <button className="rec" disabled={busy} onClick={() => selectRecommendation(r.text)} title={`relevance ${r.relevance.toFixed(2)}`}>
              <span className="rel" style={{ width: `${Math.round(r.relevance * 100)}%` }} />
              <span className="rec-text">{r.text}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
