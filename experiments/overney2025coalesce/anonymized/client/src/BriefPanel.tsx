// P1 (brief suggestions loop) and P2 (compose + draft).
import { post } from "./api.ts";
import { Status, useAsync } from "./common.tsx";
import type { Action, State } from "./state.ts";
import { composePrompt } from "../../shared/tools.ts";
import { BRIEF_FIELDS, type BriefField, type BriefSuggestion, type Doc } from "../../shared/types.ts";

const FIELD_UI: Record<BriefField, { label: string; placeholder: string; multiline?: boolean }> = {
  topic: { label: "Topic", placeholder: "What is the piece about?" },
  genre: { label: "Genre / form", placeholder: "e.g. opinion essay, blog post, short story" },
  audience: { label: "Audience", placeholder: "Who will read it?" },
  tone: { label: "Tone", placeholder: "e.g. warm, formal, playful" },
  length: { label: "Length", placeholder: "e.g. ~600 words, 5 paragraphs" },
  keyPoints: { label: "Key points", placeholder: "Points the piece must cover", multiline: true },
};

export function BriefPanel({ state, dispatch, hasDoc }: { state: State; dispatch: (a: Action) => void; hasDoc: boolean }) {
  const suggest = useAsync<BriefSuggestion[]>();
  const draft = useAsync<Doc>();
  const composed = composePrompt(state.brief, state.request); // r4, [tool_1 compose]
  const latest = state.suggestionRounds[state.suggestionRounds.length - 1];
  const briefEmpty = Object.values(state.brief).every((v) => !v.trim());

  async function runSuggest() {
    const out = await suggest.run(() => post<BriefSuggestion[]>("/api/brief/suggest", { brief: state.brief }));
    if (out) dispatch({ type: "addSuggestionRound", suggestions: out });
  }

  async function runDraft() {
    if (hasDoc && !confirm("Generate a new draft? The current document stays available in version history.")) return;
    const { prompt } = await post<{ prompt: string }>("/api/compose", { brief: state.brief, request: state.request });
    const doc = await draft.run(() => post<Doc>("/api/draft", { prompt }));
    if (doc) dispatch({ type: "commitDoc", doc });
  }

  return (
    <div className="panel brief-panel">
      <h2>Writing brief <span className="rep">r1</span></h2>
      {BRIEF_FIELDS.map((f) => {
        const ui = FIELD_UI[f];
        const props = {
          value: state.brief[f],
          placeholder: ui.placeholder,
          onChange: (e: { target: { value: string } }) => dispatch({ type: "setBriefField", field: f, value: e.target.value }),
        };
        return (
          <label key={f} className="field">
            <span>{ui.label}</span>
            {ui.multiline ? <textarea rows={3} {...props} /> : <input {...props} />}
          </label>
        );
      })}

      <div className="row">
        <button onClick={runSuggest} disabled={suggest.loading}>
          {state.suggestionRounds.length ? "↻ Suggest again" : "✨ Suggest improvements"}
        </button>
        {state.suggestionRounds.length > 0 && <span className="small muted">round {state.suggestionRounds.length}</span>}
      </div>
      <Status loading={suggest.loading} error={suggest.error} label="Editor model is reading your brief…" />
      {latest && (
        <div className="suggestions">
          <div className="small muted">Suggestions <span className="rep">r2*</span> — click "Use" to put one into the field, then edit it.</div>
          {latest.map((s, i) => (
            <div key={i} className="suggestion">
              <span className="tag">{FIELD_UI[s.field].label}</span>
              <span className="grow">{s.text}</span>
              <button className="small-btn" onClick={() => dispatch({ type: "setBriefField", field: s.field, value: s.text })}>Use</button>
              <button
                className="small-btn"
                title="Append to the field"
                onClick={() =>
                  dispatch({ type: "setBriefField", field: s.field, value: state.brief[s.field] ? `${state.brief[s.field]}\n${s.text}` : s.text })
                }
              >
                +
              </button>
            </div>
          ))}
          {state.suggestionRounds.length > 1 && (
            <details>
              <summary className="small">Earlier rounds ({state.suggestionRounds.length - 1})</summary>
              {state.suggestionRounds.slice(0, -1).map((round, r) => (
                <ul key={r} className="small muted">
                  {round.map((s, i) => <li key={i}><b>{FIELD_UI[s.field].label}:</b> {s.text}</li>)}
                </ul>
              ))}
            </details>
          )}
        </div>
      )}

      <h2>Request <span className="rep">r3</span></h2>
      <textarea
        rows={3}
        value={state.request}
        placeholder="Anything else the writer model should know (optional)"
        onChange={(e) => dispatch({ type: "setRequest", value: e.target.value })}
      />
      <details className="composed">
        <summary className="small">Composed prompt <span className="rep">r4</span></summary>
        <pre>{composed}</pre>
      </details>
      <button className="primary wide" onClick={runDraft} disabled={draft.loading || briefEmpty}>
        {hasDoc ? "Generate new draft" : "Generate draft"}
      </button>
      <Status loading={draft.loading} error={draft.error} label="Writer model is drafting…" />
    </div>
  );
}
