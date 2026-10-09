// Process 3: similar_modifiers / dissimilar_modifiers for the selected_modifier; clicking one is the
// human select of replacement_modifier, which tool_1 then writes into the prompt.

export interface ReplaceState {
  selectedModifier: string;
  loading: boolean;
  error?: string;
  similar?: { modifier: string; distance: number }[];
  dissimilar?: { modifier: string; distance: number }[];
}

export function ReplacePanel({ state, onChoose, onClose }: { state: ReplaceState; onChoose: (m: string) => void; onClose: () => void }) {
  return (
    <section className="panel replace">
      <div className="row between">
        <h2>Replace “{state.selectedModifier}”</h2>
        <button className="link" onClick={onClose}>close</button>
      </div>
      {state.loading && <div className="muted"><span className="spinner inline" /> model_2 is embedding modifiers…</div>}
      {state.error && <div className="error">{state.error}</div>}
      {state.similar && (
        <>
          <div className="label">Similar styles</div>
          <div className="chips">
            {state.similar.map((s) => (
              <button key={s.modifier} className="chip-btn sim" onClick={() => onChoose(s.modifier)} title={`cosine distance ${s.distance.toFixed(3)}`}>
                {s.modifier}
              </button>
            ))}
          </div>
          <div className="label">Dissimilar styles</div>
          <div className="chips">
            {state.dissimilar!.map((s) => (
              <button key={s.modifier} className="chip-btn dis" onClick={() => onChoose(s.modifier)} title={`cosine distance ${s.distance.toFixed(3)}`}>
                {s.modifier}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
