// Process 8 — Develop Narrative Rationale:
// human specify (rationale_strategy) → model_1 generate~ (rationale) → human specify (confirmation) → tool_3 compose (slide).
import { useState } from "react";
import { RATIONALE_STRATEGIES, type RationaleStrategy } from "../../../shared/types.ts";
import { composeRationaleSlide, generateRationale } from "../api.ts";
import { useApp } from "../state.tsx";
import { Busy, ErrorBox } from "../components/Status.tsx";

export function RationaleView({ goBottomUp, goSlides }: { goBottomUp: () => void; goSlides: () => void }) {
  const { state, dispatch } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const p = state.bottomupPerspective?.current;

  if (!p)
    return (
      <div className="view">
        <h2>3 · Rationale</h2>
        <p>The rationale mode works on your bottom-up perspective. Build one first.</p>
        <button className="primary" onClick={goBottomUp}>Go to bottom-up exploration</button>
      </div>
    );

  async function generate(strategy: RationaleStrategy) {
    dispatch({ type: "set", patch: { rationaleStrategy: strategy } });
    setError(null);
    setBusy("Writing a narration…");
    try {
      dispatch({ type: "set", patch: { rationale: await generateRationale(p!, strategy) } });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function confirmSlide() {
    if (!state.rationale) return;
    setBusy("Composing rationale slide…");
    setError(null);
    try {
      dispatch({ type: "addSlide", slide: await composeRationaleSlide(state.rationale.title, state.rationale.narration) });
      goSlides();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="view">
      <h2>3 · Rationale: why does this research matter?</h2>
      <div className="card">
        <p className="contrib">{p.contribution}</p>
        <p className="muted">{p.clusters.map((c) => c.theme).join(" · ")}</p>
      </div>
      <h3>Choose a rhetorical strategy</h3>
      <div className="strategy-grid" role="radiogroup">
        {(Object.keys(RATIONALE_STRATEGIES) as RationaleStrategy[]).map((k) => {
          const [name, desc] = RATIONALE_STRATEGIES[k].split(" — ");
          return (
            <button key={k} role="radio" aria-checked={state.rationaleStrategy === k} disabled={!!busy}
              className={`fw-card ${state.rationaleStrategy === k ? "on" : ""}`} onClick={() => generate(k)}>
              <strong>{name}</strong>
              <span>{desc}</span>
            </button>
          );
        })}
      </div>
      {busy && <Busy message={busy} />}
      {error && <ErrorBox error={error} onRetry={() => state.rationaleStrategy && generate(state.rationaleStrategy)} />}
      {state.rationale && !busy && (
        <div className="card form">
          <label>
            Slide title
            <input value={state.rationale.title} onChange={(e) => dispatch({ type: "set", patch: { rationale: { ...state.rationale!, title: e.target.value } } })} />
          </label>
          <label>
            Narration <span className="muted">(edit freely; fill in any [bracketed placeholders])</span>
            <textarea rows={8} value={state.rationale.narration}
              onChange={(e) => dispatch({ type: "set", patch: { rationale: { ...state.rationale!, narration: e.target.value } } })} />
          </label>
          <div className="row">
            <button onClick={() => state.rationaleStrategy && generate(state.rationaleStrategy)}>↻ Regenerate</button>
            <div className="spacer" />
            <button className="accent" onClick={confirmSlide}>Confirm → create rationale slide</button>
          </div>
        </div>
      )}
    </div>
  );
}
