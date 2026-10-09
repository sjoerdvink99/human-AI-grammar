import type { AppState } from '../state.ts';

/** Shows r5* + r2 together, as the state that processes 2 and 4 start from. */
export function SelectionSummary({ state }: { state: AppState }) {
  return (
    <div className="selection-summary">
      <div>
        <span className="tag">r2 brief</span> {state.brief || <em className="muted">no brief</em>}
      </div>
      <div className="chips">
        <span className="tag">r5 selected sources</span>
        {state.selections.map((s) => (
          <span key={s.sourceId} className="chip" title={s.snippet}>
            {s.title} · {s.label.theme}
          </span>
        ))}
      </div>
    </div>
  );
}
