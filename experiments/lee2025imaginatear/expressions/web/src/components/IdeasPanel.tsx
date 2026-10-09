// Processes 3–6: manual ideas, voice brainstorming (one idea / suggestions, repeatable), pick a suggestion.
import { useState } from "react";
import { api, type AppState, type BrainstormEntry } from "../api";
import { VoiceInput } from "./VoiceInput";

export function IdeasPanel(props: { state: AppState; refresh: () => void }) {
  const { state } = props;
  const [draft, setDraft] = useState("");
  const [mode, setMode] = useState<"idea" | "suggestions">("suggestions");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [spokenNote, setSpokenNote] = useState<string | null>(null);

  // process 3: human specify → manual_ideas_1
  const saveIdeas = async (ideas: string[]) => { await api.setManualIdeas(ideas); props.refresh(); };
  // process 4 / 5: model_5 translate → model_6 generate
  const brainstorm = async (request: string, spoken: boolean) => {
    setBusy(true);
    setErr(null);
    setSpokenNote(spoken ? request : null);
    try {
      await api.model6(request, mode);
      props.refresh();
    } catch (e) {
      setErr(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  };
  // process 6: human select → selected_idea_1
  const pick = async (s: string | null) => { await api.selectIdea(s); props.refresh(); };

  const history: BrainstormEntry[] = [...state.brainstorm].reverse();
  return (
    <div className="panel">
      {state.selectedIdea && (
        <div className="pinned">
          <b>📌 Selected idea</b> <span>{state.selectedIdea}</span> <button className="link" onClick={() => pick(null)}>unpin</button>
        </div>
      )}
      <h3>Brainstorm with AI</h3>
      <div className="seg">
        <button className={mode === "idea" ? "sel" : ""} onClick={() => setMode("idea")}>One idea</button>
        <button className={mode === "suggestions" ? "sel" : ""} onClick={() => setMode("suggestions")}>Suggestions</button>
      </div>
      <VoiceInput placeholder={mode === "idea" ? "e.g. “what could make this plaza feel festive?”" : "e.g. “ideas for kids near the fountain” — ask again to refine"} busy={busy} onSubmit={brainstorm} submitLabel="Ask" />
      {busy && <div className="muted"><span className="spinner" /> model_6 is thinking about this place{spokenNote ? ` — heard “${spokenNote}”` : ""}…</div>}
      {err && <div className="err">{err}</div>}
      <div className="history">
        {history.map((h, i) => (
          <div key={h.at} className={`bs ${i === 0 ? "latest" : ""}`}>
            <div className="muted small">“{h.request}” · {h.mode === "idea" ? "idea" : "suggestions"} · round {history.length - i}</div>
            {h.idea && <div><b>{h.idea.title}</b> — {h.idea.description}</div>}
            {h.suggestions && (
              <ul className="suggestions">
                {h.suggestions.map((s) => (
                  <li key={s} className={state.selectedIdea === s ? "sel" : ""} onClick={() => pick(s)} title="Select this idea">{s}</li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>

      <h3>My ideas</h3>
      <div className="row">
        <input value={draft} placeholder="Write down an idea…" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && draft.trim()) { saveIdeas([...state.manualIdeas, draft.trim()]); setDraft(""); } }} />
        <button disabled={!draft.trim()} onClick={() => { saveIdeas([...state.manualIdeas, draft.trim()]); setDraft(""); }}>Add</button>
      </div>
      <ul className="notes">
        {state.manualIdeas.map((n, i) => (
          <li key={i}>
            <input defaultValue={n} onBlur={(e) => { const v = e.target.value.trim(); if (v !== n) saveIdeas(state.manualIdeas.map((x, k) => (k === i ? v : x))); }} />
            <button className="link" onClick={() => saveIdeas(state.manualIdeas.filter((_, k) => k !== i))}>✕</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
