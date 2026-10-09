// P16: prompt_history* → human select visible_prompts* → canvas shows visible_images*.
import { promptHistory, useStore } from '../store';

export function HistoryPanel() {
  const { images, hiddenPrompts, set, setImagePrompt } = useStore();
  const history = promptHistory(images);
  if (history.length === 0) return null;
  const hidden = new Set(hiddenPrompts);
  const toggle = (p: string) => set({ hiddenPrompts: hidden.has(p) ? hiddenPrompts.filter((x) => x !== p) : [...hiddenPrompts, p] });

  return (
    <section className="panel">
      <h2>Prompt history</h2>
      <div className="row tight">
        <button className="link" onClick={() => set({ hiddenPrompts: [] })}>Show all</button>
        <button className="link" onClick={() => set({ hiddenPrompts: history.map((h) => h.prompt) })}>Hide all</button>
      </div>
      <ul className="history">
        {history.map((h, i) => (
          <li key={h.prompt}>
            <label>
              <input type="checkbox" checked={!hidden.has(h.prompt)} onChange={() => toggle(h.prompt)} />
              <span className="num">#{i + 1}</span>
              <span className="htext">{h.prompt}</span>
              <span className="count">{h.count}</span>
            </label>
            <button className="link" onClick={() => setImagePrompt(h.prompt, 'revert')} title="Use this prompt again">Reuse</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
