import { api, NewClass } from "../api";

interface Props {
  cls: NewClass;
  onChange: (c: NewClass) => void;
  reload: () => void;
  onError: (e: unknown) => void;
}

/**
 * Process 4: class_name_1 → [tool_2 compose] phrase_prompt_1 → [model_3 generate]~ raw_phrases_1
 * → [tool_2 decompose] feature_phrases_1 → [human select] selected_phrases_1.
 */
export default function PhrasePanel({ cls, onChange, reload, onError }: Props) {
  const generating = cls.phrase_status === "generating";
  const locked = cls.trained;

  const toggle = (p: string) => {
    const sel = cls.selected_phrases.includes(p)
      ? cls.selected_phrases.filter((x) => x !== p)
      : [...cls.selected_phrases, p];
    onChange({ ...cls, selected_phrases: sel });
    api.selectPhrases(cls.name, sel).catch(onError);
  };

  return (
    <section>
      <div className="section-head">
        <h3>Visual feature phrases</h3>
        <button
          disabled={generating || locked}
          onClick={() =>
            api
              .regenerate(cls.name)
              .then(reload)
              .catch(onError)
          }
        >
          {generating ? "Generating…" : "Regenerate"}
        </button>
      </div>
      {generating && (
        <div className="loading">
          <span className="spinner" /> The language model is describing “{cls.name}”…
        </div>
      )}
      {cls.phrase_status === "error" && <div className="error-box">Generation failed: {cls.phrase_error}</div>}
      {cls.feature_phrases.length > 0 && (
        <>
          <p className="muted small">Check the phrases that accurately describe the class ({cls.selected_phrases.length} selected).</p>
          <ul className="phrases">
            {cls.feature_phrases.map((p) => (
              <li key={p}>
                <label>
                  <input type="checkbox" checked={cls.selected_phrases.includes(p)} disabled={locked} onChange={() => toggle(p)} />
                  {p}
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      {(cls.phrase_prompt || cls.phrase_rounds.length > 0) && (
        <details className="small">
          <summary>Prompt and earlier generations</summary>
          {cls.phrase_rounds.map((r, i) => (
            <div key={i} className="muted">
              Round {i + 1}: {r.join(" · ")}
            </div>
          ))}
          <pre className="prompt">{cls.phrase_prompt}</pre>
        </details>
      )}
    </section>
  );
}
