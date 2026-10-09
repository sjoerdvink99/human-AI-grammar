// Process 7: selected_attention_tokens (human select) and attention_factors (human specify via sliders).

interface Props {
  tokens: string[];
  selected: number[];
  factors: Record<number, number>;
  setFactor: (i: number, f: number) => void;
  onRemove: (i: number) => void;
  onApply: () => void;
  busy: boolean;
  promptDiffers: boolean;
}

export function AttentionPanel({ tokens, selected, factors, setFactor, onRemove, onApply, busy, promptDiffers }: Props) {
  return (
    <div className="attention-panel">
      <div className="label">Adjust attention</div>
      {selected.length === 0 && <div className="muted">Click tokens in the prompt above to select over- or under-attended keywords.</div>}
      {selected.map((i) => (
        <div key={i} className="slider-row">
          <span className="tok-name">{tokens[i]}</span>
          <input type="range" min={0} max={3} step={0.1} value={factors[i] ?? 1} onChange={(e) => setFactor(i, Number(e.target.value))} />
          <span className="factor">×{(factors[i] ?? 1).toFixed(1)}</span>
          <button className="chip-x" onClick={() => onRemove(i)}>×</button>
        </div>
      ))}
      {selected.length > 0 && (
        <>
          {promptDiffers && <div className="hint">Uses the prompt of the current image, not the edited working prompt.</div>}
          <button className="primary" disabled={busy} onClick={onApply}>Regenerate with adjusted attention</button>
        </>
      )}
    </div>
  );
}
