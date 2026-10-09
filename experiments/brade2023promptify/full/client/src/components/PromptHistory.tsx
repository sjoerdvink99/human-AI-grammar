/** Process 16 — prompt history menu; toggling a prompt shows/hides its images on the canvas. */
import { promptHistory, type State } from '../store';
import type { Actions } from '../App';

export function PromptHistory({ state, actions }: { state: State; actions: Actions }) {
  const history = promptHistory(state.images);
  return (
    <section className="history">
      <h2>Prompt history</h2>
      {!history.length && <div className="small muted">Prompts you generate with are listed here.</div>}
      <ul>
        {history.map(({ prompt, count }) => (
          <li key={prompt}>
            <label>
              <input
                type="checkbox"
                checked={!state.hiddenPrompts.includes(prompt)}
                onChange={() => actions.dispatch({ type: 'togglePrompt', prompt })}
              />
              <span className="small">{prompt}</span>
              <span className="count">{count}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
