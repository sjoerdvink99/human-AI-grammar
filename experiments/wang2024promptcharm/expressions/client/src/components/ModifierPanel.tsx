// Process 3: selected_modifier → model_2 translate → tool_1 match → similar/dissimilar → human select → tool_1 modify.
// Also shows process 2's modifier_frequencies table.
import { useEffect, useState } from "react";
import { api } from "../api.ts";
import { useTask } from "../useTask.ts";
import { replaceModifier } from "../../../shared/prompt.ts";
import type { ModifierFrequency, ScoredModifier } from "../../../shared/types.ts";
import type { AppState } from "../state.ts";

interface Props {
  app: AppState;
  selectedModifier: string | null;
  onClear: () => void;
  modifierFrequencies: ModifierFrequency[];
  popularModifiers: string[];
}

export function ModifierPanel({ app, selectedModifier, onClear, modifierFrequencies, popularModifiers }: Props) {
  const task = useTask();
  const [result, setResult] = useState<{ similar: ScoredModifier[]; dissimilar: ScoredModifier[] } | null>(null);

  useEffect(() => {
    setResult(null);
    if (!selectedModifier) return;
    let stale = false;
    task.run("Embedding modifiers (model 2)…", () => api.similar(selectedModifier)).then((r) => {
      if (!stale && r) setResult(r);
    });
    return () => { stale = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedModifier]);

  const choose = (replacement: string) => {
    if (!selectedModifier) return;
    app.setPrompt(replaceModifier(app.prompt, selectedModifier, replacement)); // tool_1 modify
    onClear();
  };

  const popular = new Set(popularModifiers);
  const max = modifierFrequencies[0]?.count ?? 1;

  return (
    <section className="panel">
      <h2>2 · Swap modifiers</h2>
      {!selectedModifier && <p className="hint">Click a modifier chip under the prompt to see alternatives.</p>}
      {selectedModifier && (
        <>
          <p>
            Alternatives for <strong>{selectedModifier}</strong>{" "}
            <button className="link" onClick={onClear}>close</button>
          </p>
          {task.busy && <p className="status"><span className="spinner" /> {task.busy}</p>}
          {task.error && <p className="error">{task.error}</p>}
          {result && (
            <div className="two-col">
              <ModifierList title="Similar" items={result.similar} onPick={choose} />
              <ModifierList title="Different" items={result.dissimilar} onPick={choose} />
            </div>
          )}
        </>
      )}
      <details>
        <summary>Gallery modifier frequencies ({modifierFrequencies.length})</summary>
        <table className="freq">
          <thead><tr><th>modifier</th><th>count</th></tr></thead>
          <tbody>
            {modifierFrequencies.slice(0, 80).map((f) => (
              <tr key={f.modifier} className={popular.has(f.modifier) ? "" : "muted"}>
                <td>{f.modifier}</td>
                <td><span className="bar" style={{ width: `${(f.count / max) * 80}px` }} /> {f.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

function ModifierList({ title, items, onPick }: { title: string; items: ScoredModifier[]; onPick: (m: string) => void }) {
  return (
    <div>
      <h3>{title}</h3>
      <ul className="mod-list">
        {items.map((m) => (
          <li key={m.modifier}>
            <button className="chip" onClick={() => onPick(m.modifier)} title={`cosine ${m.score.toFixed(2)} — click to replace`}>
              {m.modifier}
            </button>
            <span className="score">{m.score.toFixed(2)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
