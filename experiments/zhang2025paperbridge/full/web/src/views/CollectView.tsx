// Process 1 — Collect and Select Publications:
// tool_1 execute → model_1 assign → human modify (rename / move topics) → human select (checkboxes).
import { useState } from "react";
import type { PaperTopics } from "../../../shared/types.ts";
import { assignTopics, fetchPapers } from "../api.ts";
import { useApp, type AppState } from "../state.tsx";
import { Busy, ErrorBox } from "../components/Status.tsx";

export function CollectView({ onContinue }: { onContinue: () => void }) {
  const { state, dispatch } = useApp();
  const [stage, setStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<AppState>) => dispatch({ type: "set", patch });

  async function collect() {
    setError(null);
    try {
      setStage("Retrieving publications from the profile…");
      const papers = await fetchPapers(state.scholarUrl);
      set({ papers, paperTopics: null, selectedPaperIds: [] });
      setStage(`Categorizing ${papers.length} papers by topic…`);
      const topics = await assignTopics(papers, state.intent);
      set({ paperTopics: topics });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStage(null);
    }
  }

  async function recategorize() {
    setError(null);
    setStage(`Categorizing ${state.papers.length} papers by topic…`);
    try {
      set({ paperTopics: await assignTopics(state.papers, state.intent) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setStage(null);
    }
  }

  const topics = state.paperTopics;
  const setTopics = (t: PaperTopics) => set({ paperTopics: t });
  const sel = new Set(state.selectedPaperIds);
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(sel);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    set({ selectedPaperIds: state.papers.map((p) => p.id).filter((id) => next.has(id)) });
  };

  return (
    <div className="view">
      <h2>1 · Collect and select your publications</h2>
      <div className="card form">
        <label>
          Google Scholar profile URL <span className="muted">(or type <code>demo</code> for a sample profile)</span>
          <input value={state.scholarUrl} placeholder="https://scholar.google.com/citations?user=…" onChange={(e) => set({ scholarUrl: e.target.value })} />
        </label>
        <label>
          Your research focus and narrative intent
          <textarea rows={3} value={state.intent} placeholder="e.g. I am preparing a job talk and want to present my work as building trustworthy human-AI tools for data analysis…"
            onChange={(e) => set({ intent: e.target.value })} />
        </label>
        <div className="row">
          {stage ? <Busy message={stage} /> : (
            <button className="primary" disabled={!state.scholarUrl.trim()} onClick={collect}>Retrieve & categorize papers</button>
          )}
          {topics && !stage && <button onClick={recategorize}>↻ Re-categorize</button>}
        </div>
        {error && <ErrorBox error={error} />}
      </div>

      {state.papers.length > 0 && !topics && !stage && (
        <p className="muted">{state.papers.length} papers retrieved; categorization not available yet.</p>
      )}

      {topics && (
        <>
          <div className="row between">
            <p className="muted">
              {state.papers.length} papers in {topics.categories.length} topics · rename topics, move papers, and tick the papers to include.
            </p>
            <div className="row">
              <button onClick={() => toggle(state.papers.map((p) => p.id), true)}>Select all</button>
              <button onClick={() => toggle(state.papers.map((p) => p.id), false)}>Clear</button>
            </div>
          </div>
          <div className="topic-grid">
            {topics.categories.map((cat) => {
              const ps = state.papers.filter((p) => topics.assignments[p.id] === cat.id);
              const allOn = ps.length > 0 && ps.every((p) => sel.has(p.id));
              return (
                <div key={cat.id} className="card topic">
                  <div className="field-head">
                    <input type="checkbox" checked={allOn} onChange={(e) => toggle(ps.map((p) => p.id), e.target.checked)} aria-label="Select all in topic" />
                    <input className="theme" value={cat.name} aria-label="Topic name"
                      onChange={(e) => setTopics({ ...topics, categories: topics.categories.map((c) => (c.id === cat.id ? { ...c, name: e.target.value } : c)) })} />
                  </div>
                  <ul className="paper-rows">
                    {ps.map((p) => (
                      <li key={p.id} className={sel.has(p.id) ? "on" : ""}>
                        <label>
                          <input type="checkbox" checked={sel.has(p.id)} onChange={(e) => toggle([p.id], e.target.checked)} />
                          <span>
                            <strong>{p.title}</strong>
                            <small className="muted"> {p.venue}{p.year ? ` · ${p.year}` : ""} · {p.citations} cit.</small>
                          </span>
                        </label>
                        <select value={cat.id} aria-label="Move to topic"
                          onChange={(e) => setTopics({ ...topics, assignments: { ...topics.assignments, [p.id]: e.target.value } })}>
                          {topics.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                      </li>
                    ))}
                    {ps.length === 0 && <li className="muted">No papers</li>}
                  </ul>
                </div>
              );
            })}
          </div>
          <div className="row">
            <button onClick={() => setTopics({ ...topics, categories: [...topics.categories, { id: `t_${Date.now()}`, name: "New topic" }] })}>+ Add topic</button>
            <div className="spacer" />
            <span className="muted">{sel.size} selected</span>
            <button className="primary" disabled={sel.size < 2} onClick={onContinue}>Explore narratives →</button>
          </div>
        </>
      )}
    </div>
  );
}
