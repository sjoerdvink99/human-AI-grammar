// Process 1 (initial_prompt → model_1 modify → model_2 generate → …) and
// process 5 (human modify prompt → model_2 generate → … → tool_1 expand).
import { api } from "../api.ts";
import { composeVersionRecord, type AppState } from "../state.ts";
import { useTask } from "../useTask.ts";
import { splitSegments } from "../../../shared/prompt.ts";

interface Props {
  app: AppState;
  selectedModifier: string | null;
  onSelectModifier: (m: string) => void;
}

export function PromptPanel({ app, selectedModifier, onSelectModifier }: Props) {
  const task = useTask();

  // Process 1: model_1 modify, then model_2 generate, then tool_3 extract / tool_1 compose.
  const refineAndGenerate = () =>
    task.run("p1", async () => {
      task.setBusy("Refining prompt (model 1)…");
      const { prompt } = await api.refine(app.initialPrompt);
      app.setPrompt(prompt);
      task.setBusy("Generating image (model 2)…");
      const gen = await api.generate(prompt);
      app.addVersion(composeVersionRecord(prompt, gen, "generate", null));
    });

  // Process 5: regenerate from the human-modified prompt.
  const regenerate = () =>
    task.run("Generating image (model 2)…", async () => {
      const gen = await api.generate(app.prompt);
      app.addVersion(composeVersionRecord(app.prompt, gen, "regenerate", app.current?.id ?? null));
    });

  const segments = splitSegments(app.prompt);
  const dirty = app.current && app.prompt.trim() !== app.current.prompt.trim();

  return (
    <section className="panel">
      <h2>1 · Describe</h2>
      <label className="field-label" htmlFor="initial">Your idea</label>
      <textarea
        id="initial"
        rows={2}
        placeholder="e.g. a cat reading in a library"
        value={app.initialPrompt}
        onChange={(e) => app.setInitialPrompt(e.target.value)}
      />
      <button className="primary" disabled={!!task.busy || !app.initialPrompt.trim()} onClick={refineAndGenerate}>
        Refine &amp; generate
      </button>

      <label className="field-label" htmlFor="prompt">
        Prompt {dirty && <span className="badge">edited</span>}
      </label>
      <textarea
        id="prompt"
        rows={5}
        placeholder="The refined prompt appears here. Edit it freely."
        value={app.prompt}
        onChange={(e) => app.setPrompt(e.target.value)}
      />
      {segments.length > 1 && (
        <div className="chips" aria-label="prompt modifiers">
          <span className="chip subject" title="subject">{segments[0]}</span>
          {segments.slice(1).map((m, i) => (
            <button
              key={i + m}
              className={`chip ${selectedModifier === m ? "active" : ""}`}
              title="Find similar / dissimilar modifiers"
              onClick={() => onSelectModifier(m)}
            >
              {m}
            </button>
          ))}
        </div>
      )}
      {app.current && (
        <button disabled={!!task.busy || !app.prompt.trim()} onClick={regenerate}>
          Regenerate with this prompt
        </button>
      )}
      {task.busy && <p className="status"><span className="spinner" /> {task.busy}</p>}
      {task.error && <p className="error">{task.error} <button className="link" onClick={task.clearError}>dismiss</button></p>}
    </section>
  );
}
