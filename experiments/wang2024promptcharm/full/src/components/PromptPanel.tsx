// Process 1 (initial_prompt -> model_1 modify~ -> prompt) and process 5 (human modify of the working prompt).
// The phrase chips are where a modifier is selected for Replace (process 3) or Explore (process 4).
import { phrases } from "../../shared/prompt";

interface Props {
  initialPrompt: string;
  setInitialPrompt: (s: string) => void;
  prompt: string;
  setPrompt: (s: string) => void;
  optimizing: boolean;
  onOptimize: () => void;
  generating: boolean;
  onGenerate: () => void;
  hasImage: boolean;
  promptChangedSinceImage: boolean;
  selectedPhrase: string | null;
  onSelectPhrase: (p: string | null) => void;
  onReplace: (p: string) => void;
  onExplore: (p: string) => void;
  onDelete: (p: string) => void;
}

export function PromptPanel(p: Props) {
  const list = phrases(p.prompt);
  return (
    <section className="panel">
      <h2>1 · Describe</h2>
      <textarea
        className="initial"
        rows={3}
        placeholder="Describe the image you want, e.g. a cat napping in a sunny library"
        value={p.initialPrompt}
        onChange={(e) => p.setInitialPrompt(e.target.value)}
      />
      <button onClick={p.onOptimize} disabled={p.optimizing || !p.initialPrompt.trim()}>
        {p.optimizing ? "Optimizing…" : "✨ Optimize prompt"}
      </button>

      <h2>2 · Working prompt</h2>
      <textarea
        rows={5}
        placeholder="The optimized prompt appears here. You can edit it directly."
        value={p.prompt}
        onChange={(e) => p.setPrompt(e.target.value)}
      />
      {list.length > 0 && (
        <div className="chips">
          {list.map((ph, i) => (
            <span key={`${ph.text}-${i}`} className={`chip ${p.selectedPhrase === ph.text ? "active" : ""}`}>
              <button className="chip-label" onClick={() => p.onSelectPhrase(p.selectedPhrase === ph.text ? null : ph.text)} title="Select this modifier">
                {ph.text}
              </button>
              <button className="chip-x" title="Delete modifier" onClick={() => p.onDelete(ph.text)}>×</button>
            </span>
          ))}
        </div>
      )}
      {p.selectedPhrase && (
        <div className="row">
          <span className="muted">“{p.selectedPhrase}”</span>
          <button className="small" onClick={() => p.onReplace(p.selectedPhrase!)}>⇄ Replace</button>
          <button className="small" onClick={() => p.onExplore(p.selectedPhrase!)}>🔍 Explore style</button>
        </div>
      )}
      <button className="primary" onClick={p.onGenerate} disabled={p.generating || !p.prompt.trim()}>
        {p.generating ? "Generating…" : p.hasImage ? "↻ Regenerate image" : "Generate image"}
      </button>
      {p.hasImage && p.promptChangedSinceImage && <div className="hint">The prompt changed since the current image.</div>}
    </section>
  );
}
