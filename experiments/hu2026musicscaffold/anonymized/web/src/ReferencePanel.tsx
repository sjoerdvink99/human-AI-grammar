// Process 3: human specify (r10) → model_3 reference (r11) → tool_3 evaluation (r12) → tool_4 suggestions (r13*) → human modify.
import { REFERENCE_STYLES, type ReferenceStyle, type Rendering, type Suggestion } from "../../shared/types.ts";
import { Media } from "./Media.tsx";

export interface ReferenceState {
  style: ReferenceStyle; // r10
  status: "idle" | "generating" | "evaluating" | "ready";
  rendering?: Rendering; // r11
  evaluation?: string; // r12
  suggestions?: Suggestion[]; // r13*
  accepted?: Record<string, boolean>;
}

export function ReferencePanel({
  state,
  disabled,
  onGenerate,
  onToggle,
  onRegenerate,
  canRegenerate,
}: {
  state: ReferenceState;
  disabled: boolean;
  onGenerate: (s: ReferenceStyle) => void;
  onToggle: (s: Suggestion, on: boolean) => void;
  onRegenerate: () => void;
  canRegenerate: boolean;
}) {
  const working = state.status === "generating" || state.status === "evaluating";
  const [summary, ...details] = (state.evaluation ?? "").split("\n");
  return (
    <div className="card">
      <h2>3 · Compare with a reference</h2>
      <p className="muted">Have a second model design its own take on your spec, then see how your sound differs.</p>
      <div className="segmented wrap">
        {REFERENCE_STYLES.map((s) => (
          <button key={s} className={s === state.style ? "on" : ""} disabled={disabled || working} onClick={() => onGenerate(s)}>
            {s}
          </button>
        ))}
      </div>
      {working && <p className="loading">{state.status === "generating" ? "model_3 is generating a reference sound…" : "Analysing both sounds…"}</p>}
      {state.rendering && <Media rendering={state.rendering} label={`Reference (${state.style})`} compact />}
      {state.status === "ready" && (
        <>
          <div className="evaluation">
            <b>{summary}</b>
            <ul>
              {details.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          </div>
          <h3>Suggested spec changes</h3>
          {state.suggestions?.length ? (
            <div className="suggestions">
              {state.suggestions.map((s) => (
                <label key={s.field} className={`sugg ${state.accepted?.[s.field] ? "on" : ""}`}>
                  <input type="checkbox" checked={!!state.accepted?.[s.field]} disabled={disabled} onChange={(e) => onToggle(s, e.target.checked)} />
                  <div>
                    <div>
                      <b className="cap">{s.field}</b> {s.current.toFixed(2)} → <b>{s.suggested.toFixed(2)}</b>
                    </div>
                    <small>{s.reason}</small>
                  </div>
                </label>
              ))}
            </div>
          ) : (
            <p className="muted">No changes suggested — your sound is close to the reference.</p>
          )}
          <p className="muted small">Ticked suggestions are written into the spec on the left, where you can fine-tune them.</p>
          <button className="primary" disabled={disabled || !canRegenerate} onClick={onRegenerate}>
            Regenerate with feedback
          </button>
        </>
      )}
    </div>
  );
}
