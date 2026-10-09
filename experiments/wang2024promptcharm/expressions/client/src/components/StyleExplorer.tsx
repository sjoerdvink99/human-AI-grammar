// Process 4: style_query_modifiers → tool_1 match → example_images/prompts → hover → inspected prompt
// → choose modifiers → tool_1 modify (append to prompt).
import { useState } from "react";
import { api, svgUrl } from "../api.ts";
import { useTask } from "../useTask.ts";
import { appendModifiers, splitModifiers } from "../../../shared/prompt.ts";
import type { DbEntry } from "../../../shared/types.ts";
import type { AppState } from "../state.ts";

type Example = DbEntry & { thumbnail: string };

export function StyleExplorer({ app, popularModifiers }: { app: AppState; popularModifiers: string[] }) {
  const task = useTask();
  const [query, setQuery] = useState<string[]>([]); // style_query_modifiers
  const [text, setText] = useState("");
  const [examples, setExamples] = useState<Example[] | null>(null);
  const [hovered, setHovered] = useState<Example | null>(null); // hovered_example
  const [pinned, setPinned] = useState<Example | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set()); // chosen_style_modifiers

  const inspected = hovered ?? pinned;
  const inspectedModifiers = inspected ? splitModifiers(inspected.prompt) : []; // tool_1 extract

  const addQuery = (m: string) => {
    const v = m.trim().toLowerCase();
    if (v && !query.includes(v)) setQuery([...query, v]);
    setText("");
  };

  const search = () =>
    task.run("Searching gallery…", async () => {
      const q = text.trim() ? [...query, text.trim().toLowerCase()] : query;
      if (text.trim()) addQuery(text);
      const r = await api.examples(q);
      setExamples(r.examples);
      setPinned(null);
      setChosen(new Set());
    });

  const toggle = (m: string) => {
    const n = new Set(chosen);
    n.has(m) ? n.delete(m) : n.add(m);
    setChosen(n);
  };

  const apply = () => {
    app.setPrompt(appendModifiers(app.prompt, [...chosen])); // tool_1 modify
    setChosen(new Set());
  };

  return (
    <section className="panel">
      <h2>3 · Explore styles</h2>
      <div className="chips">
        {query.map((q) => (
          <span key={q} className="chip active">
            {q} <button className="link" aria-label={`remove ${q}`} onClick={() => setQuery(query.filter((x) => x !== q))}>×</button>
          </span>
        ))}
      </div>
      <div className="row">
        <input
          list="popular-modifiers"
          placeholder="style modifier, e.g. watercolor"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") addQuery(text); }}
        />
        <datalist id="popular-modifiers">{popularModifiers.map((m) => <option key={m} value={m} />)}</datalist>
        <button disabled={!!task.busy || (!query.length && !text.trim())} onClick={search}>Find examples</button>
      </div>
      {task.error && <p className="error">{task.error}</p>}
      {examples && !examples.length && <p className="hint">No gallery prompts use these modifiers.</p>}
      {examples && examples.length > 0 && (
        <>
          <div className="gallery" onMouseLeave={() => setHovered(null)}>
            {examples.map((e) => (
              <img
                key={e.id}
                src={svgUrl(e.thumbnail)}
                alt={e.prompt}
                className={pinned?.id === e.id ? "pinned" : ""}
                onMouseEnter={() => setHovered(e)}
                onClick={() => { setPinned(e); setChosen(new Set()); }}
              />
            ))}
          </div>
          <p className="hint">Hover to read a prompt; click to pin it and pick modifiers.</p>
        </>
      )}
      {inspected && (
        <div className="inspector">
          <p className="example-prompt">{inspected.prompt}</p>
          {pinned && inspected.id === pinned.id && (
            <>
              <div className="chips">
                {inspectedModifiers.map((m) => (
                  <label key={m} className={`chip ${chosen.has(m) ? "active" : ""}`}>
                    <input type="checkbox" checked={chosen.has(m)} onChange={() => toggle(m)} /> {m}
                  </label>
                ))}
              </div>
              <button disabled={!chosen.size} onClick={apply}>Add {chosen.size || ""} to prompt</button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
